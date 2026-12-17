import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { OnboardingService } from '../application/services/onboarding.service';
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

const validPng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01]);
const makeFile = (fieldname: string) =>
  ({
    fieldname,
    originalname: `${fieldname}.png`,
    mimetype: 'image/png',
    size: validPng.length,
    buffer: validPng,
  }) as Express.Multer.File;

describe('OnboardingService targeted invite security', () => {
  let prisma: any;
  let configService: any;
  let mailService: any;
  let notifications: any;
  let audit: any;
  let service: OnboardingService;

  beforeEach(() => {
    prisma = {
      onboardingInvite: {
        findFirst: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
      },
      employee: { findFirst: jest.fn().mockResolvedValue(null), findMany: jest.fn().mockResolvedValue([]) },
      user: { findFirst: jest.fn().mockResolvedValue(null) },
      department: { findFirst: jest.fn().mockResolvedValue(null) },
      $transaction: jest.fn(),
    };
    configService = {
      get: jest.fn((key: string) =>
        key === 'JWT_ACCESS_SECRET' ? 'onboarding-hmac-secret-key' : 'http://localhost:3000',
      ),
    };
    mailService = { sendOnboardingWelcomeEmail: jest.fn(), sendOnboardingActionEmail: jest.fn() };
    notifications = { notifyHr: jest.fn().mockResolvedValue(undefined) };
    audit = { log: jest.fn().mockResolvedValue(undefined) };
    service = new OnboardingService(prisma, configService, mailService, notifications, audit);
  });

  const baseClaimBody = (workEmail: string) => ({
    token: 'raw-invite-token-123',
    name: 'Alice Candidate',
    work_email: workEmail,
    personal_email: 'alice.personal@gmail.com',
    phone: '9999999999',
    employment_type: 'intern',
    password: 'StrongPassword123',
    personal_info: {
      present_address_line_1: '123 Main St',
      same_as_present: true,
    },
    bank_statutory: {
      aadhaar_number: '123456789012',
      pan_number: 'ABCDE1234F',
    },
  });

  it('rejects claiming a targeted invite with a mismatched work_email', async () => {
    prisma.onboardingInvite.findFirst.mockResolvedValue({
      id: 'inv-1',
      companyId: 'comp-1',
      recipientEmail: 'alice@worexa.com',
      usedAt: null,
      expiresAt: new Date(Date.now() + 3600_000),
      company: { id: 'comp-1', name: 'Worexa', slug: 'worexa' },
    });

    await expect(
      service.claimOnboardingInvite(baseClaimBody('attacker@worexa.com'), []),
    ).rejects.toThrow(ForbiddenException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('prevents concurrent double-claim of the same invite atomically inside transaction', async () => {
    prisma.onboardingInvite.findFirst.mockResolvedValue({
      id: 'inv-2',
      companyId: 'comp-1',
      recipientEmail: 'alice@worexa.com',
      usedAt: null,
      expiresAt: new Date(Date.now() + 3600_000),
      createdAt: new Date(),
      createdBy: 'HR Admin',
      company: { id: 'comp-1', name: 'Worexa', slug: 'worexa' },
    });

    prisma.$transaction.mockImplementation(async (cb: any) =>
      cb({
        onboardingInvite: { updateMany: jest.fn().mockResolvedValue({ count: 0 }) },
      }),
    );

    await expect(
      service.claimOnboardingInvite(baseClaimBody('alice@worexa.com'), [
        makeFile('profile_photo'),
        makeFile('aadhaar_photo'),
        makeFile('pan_photo'),
        makeFile('certificates'),
      ]),
    ).rejects.toThrow(ConflictException);
  });

  it('stores normalized recipientEmail when generating a targeted invite link', async () => {
    prisma.onboardingInvite.create.mockResolvedValue({ id: 'inv-new' });
    const result = await service.generateOpenInviteLink(hrUser, {
      recipient_email: '  NewHire@Worexa.com ',
    });

    const rawToken = result.setup_url.split('invite=')[1];
    const savedHash = prisma.onboardingInvite.create.mock.calls[0][0].data.tokenHash;
    const plainSha256 = crypto.createHash('sha256').update(rawToken).digest('hex');

    expect(savedHash).toMatch(/^[a-f0-9]{64}$/);
    expect(savedHash).not.toBe(plainSha256);
    expect(prisma.onboardingInvite.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          recipientEmail: 'newhire@worexa.com',
        }),
      }),
    );
  });

  it('prevents an employee from self-downgrading employment_type to intern in ESS draft', async () => {
    prisma.employee.findFirst.mockResolvedValue({
      id: 'emp-1',
      companyId: 'comp-1',
      name: 'Full Time Emp',
      email: 'ft@worexa.com',
      employmentType: 'full_time',
    });
    prisma.employeeOnboarding = {
      findUnique: jest.fn().mockResolvedValue({
        id: 'onb-1',
        companyId: 'comp-1',
        employeeId: 'emp-1',
        status: 'ess_in_progress',
        jobAssignment: { employment_type: 'full_time' },
        formConfig: {},
        documents: { items: [] },
      }),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    };
    prisma.$transaction.mockImplementation(async (cb: any) => cb(prisma));
    prisma.employee.update = jest.fn();

    await service.saveEssDraft(
      { ...hrUser, id: 'emp-1', role: 'employee' },
      { employment_type: 'intern', personal_info: { phone: '9999999999' } },
    );

    expect(prisma.employee.update).not.toHaveBeenCalled();
  });

  it('locks ESS edits and rejects unconfigured doc_type uploads once onboarding is submitted', async () => {
    prisma.employee.findFirst.mockResolvedValue({
      id: 'emp-1',
      companyId: 'comp-1',
      name: 'Alex Emp',
      email: 'alex@worexa.com',
      employmentType: 'full_time',
    });
    prisma.employeeOnboarding = {
      findUnique: jest.fn().mockResolvedValue({
        id: 'onb-1',
        companyId: 'comp-1',
        employeeId: 'emp-1',
        status: 'submitted',
        formConfig: {},
        documents: { items: [] },
      }),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    };
    prisma.$transaction.mockImplementation(async (cb: any) => cb(prisma));

    await expect(
      service.saveEssDraft({ ...hrUser, id: 'emp-1', role: 'employee' }, { personal_info: {} }),
    ).rejects.toThrow(BadRequestException);

    prisma.employeeOnboarding.findUnique.mockResolvedValue({
      id: 'onb-1',
      employeeId: 'emp-1',
      status: 'ess_in_progress',
      formConfig: {},
      documents: { items: [] },
    });

    await expect(
      service.uploadEssDocument(
        { ...hrUser, id: 'emp-1', role: 'employee' },
        'Arbitrary Spoofed Slot',
        makeFile('doc'),
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it('prevents concurrent double-claim of completePasswordSetup atomically inside transaction', async () => {
    prisma.employeeOnboarding = {
      findFirst: jest.fn().mockResolvedValue({
        id: 'onb-setup-1',
        companyId: 'comp-1',
        employeeId: 'emp-1',
        status: 'invited',
        employee: { email: 'emp@worexa.com', name: 'Emp' },
        company: { slug: 'worexa' },
      }),
    };
    prisma.$transaction.mockImplementation(async (cb: any) =>
      cb({
        employeeOnboarding: { updateMany: jest.fn().mockResolvedValue({ count: 0 }) },
      }),
    );

    await expect(
      service.completePasswordSetup('raw-setup-token', 'StrongPassword123'),
    ).rejects.toThrow(ConflictException);
  });

  it('stores ESS uploaded documents in FileStorageService without persisting data_url in Postgres, and cleans up on delete', async () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'worexa-onb-docs-'));
    try {
      const storage = new FileStorageService(undefined, tmpRoot);
      const pdfBytes = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF');
      const empRecord = {
        id: 'emp-1',
        companyId: 'comp-1',
        name: 'Alex Emp',
        email: 'alex@worexa.com',
        employmentType: 'intern',
      };
      let savedOnboardingDocJson: any = { items: [] };

      const localPrisma: any = {
        employee: { findFirst: jest.fn().mockResolvedValue(empRecord) },
        employeeOnboarding: {
          findUnique: jest.fn().mockImplementation(async () => ({
            id: 'onb-1',
            companyId: 'comp-1',
            employeeId: 'emp-1',
            status: 'ess_in_progress',
            jobAssignment: { employment_type: 'intern' },
            formConfig: {},
            documents: savedOnboardingDocJson,
          })),
          findFirst: jest.fn().mockImplementation(async () => ({
            id: 'onb-1',
            companyId: 'comp-1',
            employeeId: 'emp-1',
            documents: savedOnboardingDocJson,
          })),
          updateMany: jest.fn().mockImplementation(async ({ data }) => {
            savedOnboardingDocJson = data.documents;
            return { count: 1 };
          }),
        },
        $transaction: jest.fn().mockImplementation(async (cb: any) => cb(localPrisma)),
      };

      const isolatedService = new OnboardingService(
        localPrisma,
        configService,
        mailService,
        notifications,
        audit,
        undefined,
        storage,
      );

      const empUser: AuthenticatedUser = { ...hrUser, id: 'emp-1', role: 'employee' };
      const uploadedRes = await isolatedService.uploadEssDocument(empUser, 'PAN Photo', {
        fieldname: 'file',
        originalname: 'pan.pdf',
        mimetype: 'application/pdf',
        size: pdfBytes.length,
        buffer: pdfBytes,
      } as Express.Multer.File);

      expect(savedOnboardingDocJson.items).toHaveLength(1);
      const savedItem = savedOnboardingDocJson.items[0];
      expect(savedItem.data_url).toBeUndefined();
      expect(isStorageKey(savedItem.storage_key)).toBe(true);
      expect(uploadedRes.documents.items[0].has_file).toBe(true);

      const downloaded = await isolatedService.downloadDocument(empUser, 'onb-1', savedItem.id);
      expect(downloaded.mime).toBe('application/pdf');
      expect(downloaded.bytes.equals(pdfBytes)).toBe(true);

      await isolatedService.removeEssDocument(empUser, savedItem.id);
      expect(savedOnboardingDocJson.items).toHaveLength(0);
      await expect(storage.readBytes(savedItem.storage_key)).resolves.toBeNull();
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it('excludes inactive employees in getHrDashboard query and blocks initiating inactive employees', async () => {
    const localPrisma: any = {
      employee: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'emp-active',
            companyId: 'comp-1',
            employeeCode: 'WT001',
            name: 'Active User',
            email: 'active@worexa.com',
            status: 'active',
            employmentType: 'full_time',
            joiningDate: new Date('2026-01-01T00:00:00Z'),
          },
        ]),
        findFirst: jest.fn().mockResolvedValue({
          id: 'emp-inactive',
          companyId: 'comp-1',
          employeeCode: 'WT002',
          name: 'Inactive User',
          email: 'inactive@worexa.com',
          status: 'inactive',
        }),
      },
      employeeOnboarding: { findMany: jest.fn().mockResolvedValue([]) },
      applicant: { findMany: jest.fn().mockResolvedValue([]) },
      company: { findUnique: jest.fn().mockResolvedValue({ id: 'comp-1', name: 'Worexa' }) },
    };

    const isolatedService = new OnboardingService(
      localPrisma,
      configService,
      mailService,
      notifications,
      audit,
    );

    const dash = await isolatedService.getHrDashboard(hrUser);
    expect(localPrisma.employee.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          companyId: 'comp-1',
          status: { equals: 'active', mode: 'insensitive' },
        },
      }),
    );
    expect(dash.records).toHaveLength(1);
    expect(dash.records[0].employee_status).toBe('active');

    await expect(
      isolatedService.generateOnboardingLink(hrUser, { employee_id: 'emp-inactive' }),
    ).rejects.toThrow(BadRequestException);
  });
});
