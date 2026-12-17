import { BadRequestException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import * as bcrypt from 'bcryptjs';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import sharp from 'sharp';
import { EmployeesService } from '../application/services/employees.service';
import { UpsertEmployeeDto } from '../application/dto/employees.dto';
import {
  FileStorageService,
  isStorageKey,
} from '../../../infrastructure/storage/file-storage.service';
import type { AuthenticatedUser } from '../../../core/decorators/current-user.decorator';

const hrUser: AuthenticatedUser = {
  id: 'hr-1',
  name: 'HR Admin',
  email: 'hr@worexa.com',
  role: 'hr',
  companyId: 'comp-1',
  companyDb: 'worexa',
  companyName: 'Worexa',
  companySlug: 'worexa',
  soundEnabled: false,
  voiceEnabled: false,
  voiceVolume: 1,
  selectedVoice: 'default',
};

describe('EmployeesService password security', () => {
  let prisma: any;
  let audit: any;
  let repo: any;
  let service: EmployeesService;

  beforeEach(() => {
    prisma = {
      employee: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockImplementation(async ({ data }) => ({
          id: 'emp-new',
          ...data,
          createdAt: new Date(),
          updatedAt: new Date(),
        })),
        update: jest.fn().mockImplementation(async ({ data }) => ({
          id: 'emp-1',
          employeeCode: 'EMP001',
          name: 'Alex',
          email: 'alex@worexa.com',
          ...data,
          createdAt: new Date(),
          updatedAt: new Date(),
        })),
        delete: jest.fn().mockResolvedValue({ id: 'emp-1' }),
      },
      department: { findFirst: jest.fn().mockResolvedValue(null) },
      refreshToken: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    };
    audit = { log: jest.fn().mockResolvedValue(undefined) };
    repo = { findHierarchyProjection: jest.fn() };
    service = new EmployeesService(prisma, audit, repo);
  });

  it('never uses predictable default password123 when password is omitted during employee creation', async () => {
    await service.create(hrUser, {
      employee_code: 'EMP099',
      name: 'Alex Morgan',
      email: 'alex@worexa.com',
      joining_date: '2026-12-01',
    });

    expect(prisma.employee.create).toHaveBeenCalledTimes(1);
    const savedHash = prisma.employee.create.mock.calls[0][0].data.passwordHash;
    expect(typeof savedHash).toBe('string');
    expect(savedHash.startsWith('$2')).toBe(true);
    await expect(bcrypt.compare('password123', savedHash)).resolves.toBe(false);
    await expect(bcrypt.compare('', savedHash)).resolves.toBe(false);
  });

  it('rejects short passwords under 8 characters on employee create and update', async () => {
    await expect(
      service.create(hrUser, {
        employee_code: 'EMP100',
        name: 'Short Pass',
        email: 'short@worexa.com',
        joining_date: '2026-12-01',
        password: '123',
      }),
    ).rejects.toThrow(BadRequestException);

    prisma.employee.findFirst.mockResolvedValueOnce({ id: 'emp-1', companyId: 'comp-1' });
    await expect(
      service.update(hrUser, 'emp-1', { password: 'abc' }),
    ).rejects.toThrow(BadRequestException);
  });

  it('revokes active refresh tokens when HR resets an employee password or deactivates/deletes them', async () => {
    prisma.employee.findFirst.mockResolvedValueOnce({
      id: 'emp-1',
      companyId: 'comp-1',
      email: 'alex@worexa.com',
    });
    await service.update(hrUser, 'emp-1', { password: 'NewStrongPassword!1' });
    expect(prisma.refreshToken.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { companyId: 'comp-1', subjectId: 'emp-1', revokedAt: null },
      }),
    );

    prisma.refreshToken.updateMany.mockClear();
    prisma.employee.findFirst.mockResolvedValueOnce({
      id: 'emp-1',
      companyId: 'comp-1',
      email: 'alex@worexa.com',
    });
    await service.update(hrUser, 'emp-1', { status: 'inactive' });
    expect(prisma.refreshToken.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { companyId: 'comp-1', subjectId: 'emp-1', revokedAt: null },
      }),
    );

    prisma.refreshToken.updateMany.mockClear();
    prisma.employee.findFirst.mockResolvedValueOnce({
      id: 'emp-1',
      companyId: 'comp-1',
      employeeCode: 'EMP001',
      email: 'alex@worexa.com',
    });
    await service.remove(hrUser, 'emp-1');
    expect(prisma.refreshToken.updateMany).toHaveBeenCalledTimes(1);
    expect(prisma.employee.delete).toHaveBeenCalledTimes(1);
  });

  it('rejects spoofed HTML/SVG uploads disguised with image/png mimetype in processProfileImage', async () => {
    const fakePngFile = {
      mimetype: 'image/png',
      originalname: 'exploit.png',
      buffer: Buffer.from('<script>alert("xss")</script>'),
    } as Express.Multer.File;

    await expect(service.processProfileImage(fakePngFile)).resolves.toBeNull();
  });

  it('redacts phone and sensitive personal/salary fields for non-self employee directory viewers', () => {
    const colleague = {
      id: 'emp-2',
      employeeCode: 'EMP002',
      name: 'Colleague Two',
      email: 'colleague@worexa.com',
      phone: '+91-9876543210',
      basicSalary: 95000,
      status: 'active',
      role: 'employee',
      personalProfile: { pan: 'ABCDE1234F' },
      emergencyContact: { phone: '+91-9999999999' },
      compensationDetails: { bank_account: '123456789' },
    };

    const employeeViewer: AuthenticatedUser = {
      ...hrUser,
      id: 'emp-1',
      role: 'employee',
    };

    const peerView = service.normaliseEmployee(colleague, false, employeeViewer);
    expect(peerView.phone).toBeUndefined();
    expect(peerView.basic_salary).toBeUndefined();
    expect(peerView.personal_profile).toBeUndefined();
    expect(peerView.compensation_details).toBeUndefined();

    const selfView = service.normaliseEmployee(colleague, false, {
      ...employeeViewer,
      id: 'emp-2',
    });
    expect(selfView.phone).toBe('+91-9876543210');

    const hrView = service.normaliseEmployee(colleague, false, hrUser);
    expect(hrView.phone).toBe('+91-9876543210');
    expect(hrView.basic_salary).toBe(95000);
  });

  it('stores employee avatars in FileStorageService instead of base64 DB blobs while serving legacy data URLs', async () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'worexa-emp-avatar-'));
    try {
      const storage = new FileStorageService(undefined, tmpRoot);
      prisma.user = { findFirst: jest.fn().mockResolvedValue(null) };
      prisma.employeeOnboarding = { findUnique: jest.fn().mockResolvedValue(null) };
      const isolatedService = new EmployeesService(prisma, audit, repo, undefined, storage);

      const pngBuffer = await sharp({
        create: { width: 40, height: 40, channels: 3, background: { r: 30, g: 120, b: 200 } },
      })
        .png()
        .toBuffer();

      const created = await isolatedService.create(
        hrUser,
        {
          employee_code: 'EMP500',
          name: 'Disk Avatar',
          email: 'avatar@worexa.com',
          joining_date: '2026-12-10',
        },
        {
          fieldname: 'profile_image',
          originalname: 'face.png',
          mimetype: 'image/png',
          size: pngBuffer.length,
          buffer: pngBuffer,
        } as Express.Multer.File,
      );

      const storedKey = prisma.employee.create.mock.calls[0][0].data.profileImage;
      expect(isStorageKey(storedKey)).toBe(true);
      expect(storedKey).not.toContain('data:');
      expect(created.profile_image).toMatch(/^employees\/emp-new\/avatar\?v=\d+$/);

      prisma.employee.findFirst.mockResolvedValueOnce({ profileImage: storedKey });
      const fetched = await isolatedService.getAvatar('comp-1', 'emp-new');
      expect(fetched?.mime).toBe('image/jpeg');
      expect(fetched?.bytes.length).toBeGreaterThan(0);

      // Removing employee deletes disk file cleanly.
      prisma.employee.findFirst.mockResolvedValueOnce({
        id: 'emp-new',
        companyId: 'comp-1',
        employeeCode: 'EMP500',
        email: 'avatar@worexa.com',
        profileImage: storedKey,
      });
      await isolatedService.remove(hrUser, 'emp-new');
      await expect(storage.readBytes(storedKey)).resolves.toBeNull();

      // Legacy base64 data URL still serves cleanly for unmigrated rows.
      prisma.employee.findFirst.mockResolvedValueOnce({
        profileImage: `data:image/png;base64,${pngBuffer.toString('base64')}`,
      });
      const legacy = await isolatedService.getAvatar('comp-1', 'emp-legacy');
      expect(legacy?.mime).toBe('image/png');
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it('preserves existing dateOfBirth when updating an ES2022 UpsertEmployeeDto omitting date_of_birth', async () => {
    prisma.employee.findFirst.mockResolvedValueOnce({
      id: 'emp-1',
      companyId: 'comp-1',
      employeeCode: 'EMP001',
      name: 'Alex',
      email: 'alex@worexa.com',
      dateOfBirth: new Date('1995-05-12T00:00:00.000Z'),
      status: 'active',
    });

    const es2022Dto = plainToInstance(UpsertEmployeeDto, {
      status: 'on_leave',
    });
    // ES2022 class fields materialize `date_of_birth: undefined` as own property
    expect('date_of_birth' in es2022Dto).toBe(true);
    expect(es2022Dto.date_of_birth).toBeUndefined();

    await service.update(hrUser, 'emp-1', es2022Dto);

    expect(prisma.employee.update).toHaveBeenCalledTimes(1);
    const updatePayload = prisma.employee.update.mock.calls[0][0].data;
    expect(updatePayload.status).toBe('on_leave');
    expect('dateOfBirth' in updatePayload).toBe(false);
  });
});
