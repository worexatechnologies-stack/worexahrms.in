import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import * as bcrypt from 'bcryptjs';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import sharp from 'sharp';
import { PrismaService } from '../../../../infrastructure/database/prisma.service';
import { RedisService } from '../../../../infrastructure/cache/redis.service';
import { AuditService } from '../../../../infrastructure/logging/audit.service';
import {
  FileStorageService,
  isStorageKey,
  parseDataUrl,
} from '../../../../infrastructure/storage/file-storage.service';
import { AuthenticatedUser, isManagementRole } from '../../../../core/decorators/current-user.decorator';
import {
  formatDateIst,
  isUuid,
  toPublicAvatarPath,
} from '../../../../shared/utils/response.util';
import {
  detectVerifiedMime,
  sanitizeDownloadFilename,
} from '../../../../shared/utils/file-signature.util';
import {
  EMPLOYEE_REPOSITORY,
  type IEmployeeRepository,
} from '../../domain/interfaces/employee-repository.interface';
import { buildOrgHierarchyForest } from '../../algorithms/org-hierarchy.algorithm';

const PROFILE_GROUPS = [
  'personal_profile',
  'emergency_contact',
  'employment_details',
  'compensation_details',
  'it_profile',
] as const;

@Injectable()
export class EmployeesService {
  private fallbackStorage?: FileStorageService;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Inject(EMPLOYEE_REPOSITORY)
    private readonly employeeRepo: IEmployeeRepository,
    @Optional() private readonly redis?: RedisService,
    @Optional() private readonly fileStorage?: FileStorageService,
  ) {}

  private get storage(): FileStorageService {
    if (this.fileStorage) return this.fileStorage;
    if (!this.fallbackStorage) {
      this.fallbackStorage = new FileStorageService();
    }
    return this.fallbackStorage;
  }

  async getOrgHierarchy(user: AuthenticatedUser) {
    const rows = await this.employeeRepo.findHierarchyProjection(user.companyId);
    const { roots, cyclesDetected } = buildOrgHierarchyForest(rows);
    return {
      total_employees: rows.length,
      roots,
      cycles_detected: cyclesDetected,
    };
  }

  private sanitizeProfileGroups(body: Record<string, any>) {
    const out: Record<string, any> = {};
    for (const group of PROFILE_GROUPS) {
      let raw = body[group];
      if (typeof raw === 'string') {
        try {
          raw = JSON.parse(raw);
        } catch {
          raw = null;
        }
      }
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
      const clean: Record<string, any> = {};
      for (const [k, v] of Object.entries(raw)) {
        if (!/^[a-z][a-z0-9_]{0,49}$/i.test(k)) continue;
        if (v !== null && typeof v === 'object') continue;
        clean[k] = typeof v === 'string' ? v.trim() : v;
      }
      out[group] = clean;
    }
    return out;
  }

  async processProfileImage(file?: Express.Multer.File): Promise<Buffer | null> {
    if (!file || !file.buffer || file.buffer.length === 0) return null;
    const allowed = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp']);
    const verifiedMime = detectVerifiedMime(file.buffer, allowed);
    if (!verifiedMime) return null;

    try {
      const normalizedIntermediate = await sharp(file.buffer, {
        limitInputPixels: 25_000_000,
        failOn: 'truncated',
      })
        .rotate()
        .resize(300, 300, { fit: 'inside', withoutEnlargement: true })
        .flatten({ background: '#ffffff' })
        .png()
        .toBuffer();

      let quality = 85;
      let buf = await sharp(normalizedIntermediate).jpeg({ quality }).toBuffer();

      while (buf.length > 95 * 1024 && quality >= 25) {
        quality -= 15;
        buf = await sharp(normalizedIntermediate).jpeg({ quality }).toBuffer();
      }
      return buf;
    } catch {
      return null;
    }
  }

  normaliseEmployee(emp: any, useAvatarUrl = false, viewer?: AuthenticatedUser) {
    const isEmployeeViewer = viewer && !isManagementRole(viewer.role);
    const isSelf = viewer && emp.id === viewer.id;

    const doc: Record<string, any> = {
      id: emp.id,
      _id: emp.id,
      employee_code: emp.employeeCode,
      name: emp.name,
      email: emp.email,
      phone: emp.phone ?? null,
      department: emp.department ?? null,
      designation: emp.designation ?? null,
      branch: emp.branch ?? null,
      employment_type: emp.employmentType ?? 'full_time',
      basic_salary: Number(emp.basicSalary ?? 0),
      status: emp.status ?? 'active',
      role: emp.role ?? 'employee',
      joining_date: formatDateIst(emp.joiningDate),
      date_of_birth: formatDateIst(emp.dateOfBirth),
      profile_image:
        useAvatarUrl || isStorageKey(emp.profileImage)
          ? toPublicAvatarPath(emp.id, emp.profileImage, emp.updatedAt)
          : emp.profileImage && String(emp.profileImage).trim()
            ? emp.profileImage
            : null,
      reporting_manager: emp.reportingManager ?? null,
      shift: emp.shift ?? null,
      is_paused: Boolean(emp.isPaused),
      personal_profile: emp.personalProfile ?? undefined,
      emergency_contact: emp.emergencyContact ?? undefined,
      employment_details: emp.employmentDetails ?? undefined,
      compensation_details: emp.compensationDetails ?? undefined,
      it_profile: emp.itProfile ?? undefined,
      created_at: formatDateIst(emp.createdAt),
      updated_at: formatDateIst(emp.updatedAt),
    };

    if (isEmployeeViewer && !isSelf) {
      delete doc.phone;
      delete doc.basic_salary;
      delete doc.compensation_details;
      delete doc.bank_account;
      delete doc.personal_profile;
      delete doc.emergency_contact;
      delete doc.employment_details;
      delete doc.it_profile;
      delete doc.date_of_birth;
    }

    return doc;
  }

  private async resolveEmployeeWhere(companyId: string, id: string) {
    if (isUuid(id)) return { id, companyId };
    return { companyId, legacyMongoId: id };
  }

  async list(
    user: AuthenticatedUser,
    query: {
      page?: string;
      limit?: string;
      per_page?: string;
      status?: string;
      department?: string;
      employment_type?: string;
      search?: string;
      mode?: string;
    },
  ) {
    const isEmployee = !isManagementRole(user.role);
    const status = isEmployee
      ? 'active'
      : query.status === 'all'
        ? ''
        : query.status || '';
    const department = query.department || '';
    const employmentType = query.employment_type || '';
    const search = (query.search || '').trim();
    const isDirMode = isEmployee || query.mode === 'directory';

    const where: any = { companyId: user.companyId };
    if (status) where.status = status;
    if (department) where.department = department;
    if (employmentType) where.employmentType = employmentType;
    if (search) {
      where.OR = [
        { name: { contains: search, mode: 'insensitive' } },
        { email: { contains: search, mode: 'insensitive' } },
        { employeeCode: { contains: search, mode: 'insensitive' } },
        { designation: { contains: search, mode: 'insensitive' } },
      ];
    }

    const pageInput = query.page;
    const limitInput = query.limit ?? query.per_page;
    const isPaginated = Boolean(pageInput !== undefined || limitInput !== undefined || isDirMode);

    if (!isPaginated) {
      const docs = await this.prisma.employee.findMany({
        where,
        orderBy: { employeeCode: 'asc' },
        take: 500,
      });
      return docs.map((d) => this.normaliseEmployee(d, true, user));
    }

    const parsedPage = Number(pageInput);
    const pageVal = Number.isInteger(parsedPage) && parsedPage >= 1 ? parsedPage : 1;
    const allowedLimits = [25, 50, 100, 250, 500];
    const parsedLimit = Number(limitInput);
    const rawLimit = Number.isInteger(parsedLimit) && parsedLimit >= 1 ? parsedLimit : 25;
    const limitVal = allowedLimits.includes(rawLimit)
      ? rawLimit
      : Math.min(500, Math.max(1, rawLimit));

    const [total, docs, totalRegistered, activeWorkforce, fullTimeActive, departmentRecords, distinctEmpDepts] = await Promise.all([
      this.prisma.employee.count({ where }),
      this.prisma.employee.findMany({
        where,
        orderBy: { employeeCode: 'asc' },
        skip: (pageVal - 1) * limitVal,
        take: limitVal,
      }),
      this.prisma.employee.count({ where: { companyId: user.companyId } }),
      this.prisma.employee.count({ where: { companyId: user.companyId, status: 'active' } }),
      this.prisma.employee.count({
        where: {
          companyId: user.companyId,
          status: 'active',
          employmentType: 'full_time',
        },
      }),
      this.prisma.department.count({ where: { companyId: user.companyId } }),
      this.prisma.employee.findMany({
        where: { companyId: user.companyId, department: { not: null } },
        distinct: ['department'],
        select: { department: true },
      }),
    ]);

    const distinctDeptCount = distinctEmpDepts.filter((d) => String(d.department || '').trim() !== '').length;
    const employees = docs.map((d) => this.normaliseEmployee(d, true, user));
    return {
      employees,
      summary: {
        total: totalRegistered,
        active: activeWorkforce,
        departments: departmentRecords > 0 ? departmentRecords : distinctDeptCount,
        full_time: fullTimeActive,
      },
      pagination: {
        page: pageVal,
        limit: limitVal,
        per_page: limitVal,
        total,
        pages: Math.ceil(total / Math.max(1, limitVal)),
        hasMore: pageVal * limitVal < total,
      },
    };
  }

  async getOne(user: AuthenticatedUser, id: string) {
    const emp = await this.prisma.employee.findFirst({
      where: await this.resolveEmployeeWhere(user.companyId, id),
    });
    if (!emp) throw new NotFoundException('Employee not found.');
    return this.normaliseEmployee(emp, true, user);
  }

  async getDepartmentNames(user: AuthenticatedUser) {
    const cacheKey = `dept:${user.companyId}:names`;
    const cached = await this.redis?.getJson<string[]>(cacheKey);
    if (cached) return cached;

    const depts = await this.prisma.department.findMany({
      where: { companyId: user.companyId },
      orderBy: { name: 'asc' },
      select: { name: true },
    });
    const names = depts.map((d) => d.name);
    await this.redis?.setJson(cacheKey, names, 120);
    return names;
  }

  async getAvatar(companyId: string, id: string): Promise<{ mime: string; bytes: Buffer } | null> {
    const emp = await this.prisma.employee.findFirst({
      where: await this.resolveEmployeeWhere(companyId, id),
      select: { profileImage: true },
    });
    let raw = emp?.profileImage ?? null;
    if (!raw) {
      const hr = await this.prisma.user.findFirst({
        where: isUuid(id) ? { id, companyId } : { companyId, legacyMongoId: id },
        select: { profileImage: true },
      });
      raw = hr?.profileImage ?? null;
    }
    if (!raw || !String(raw).trim()) return null;
    raw = String(raw).trim();

    const allowedImages = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp']);
    if (isStorageKey(raw)) {
      const bytes = await this.storage.readBytes(raw);
      if (bytes) {
        const verifiedMime = detectVerifiedMime(bytes, allowedImages);
        if (verifiedMime) {
          return { mime: verifiedMime, bytes };
        }
      }
      return null;
    }

    if (raw.startsWith('data:')) {
      const parsed = parseDataUrl(raw);
      if (parsed) {
        const verifiedMime = detectVerifiedMime(parsed.bytes, allowedImages);
        if (verifiedMime) {
          return { mime: verifiedMime, bytes: parsed.bytes };
        }
      }
      return null;
    }

    const uploadsRoot = path.resolve(process.cwd(), '../../api');
    const legacyUploadsDir = path.resolve(uploadsRoot, raw.replace(/^\/+/, ''));
    if (
      legacyUploadsDir.startsWith(`${uploadsRoot}${path.sep}`) &&
      fs.existsSync(legacyUploadsDir) &&
      fs.statSync(legacyUploadsDir).isFile()
    ) {
      const bytes = fs.readFileSync(legacyUploadsDir);
      const verifiedMime = detectVerifiedMime(bytes, allowedImages);
      if (verifiedMime) {
        return { mime: verifiedMime, bytes };
      }
    }
    return null;
  }

  async create(
    user: AuthenticatedUser,
    body: Record<string, any>,
    file?: Express.Multer.File,
  ) {
    const missing: string[] = [];
    for (const f of ['employee_code', 'name', 'email', 'joining_date']) {
      if (!body[f] || String(body[f]).trim() === '') missing.push(f);
    }
    if (missing.length > 0) {
      throw new BadRequestException(`Required fields missing: ${missing.join(', ')}.`);
    }

    const employeeCode = String(body.employee_code).trim();
    const email = String(body.email).trim().toLowerCase();

    const [dupCode, dupEmail, dupUserEmail] = await Promise.all([
      this.prisma.employee.findFirst({
        where: { companyId: user.companyId, employeeCode },
      }),
      this.prisma.employee.findFirst({
        where: { companyId: user.companyId, email },
      }),
      this.prisma.user?.findFirst({
        where: { companyId: user.companyId, email },
        select: { id: true },
      }) ?? Promise.resolve(null),
    ]);
    if (dupCode) throw new ConflictException('Employee code already exists.');
    if (dupEmail || dupUserEmail) throw new ConflictException('Email already exists.');

    const avatarBuffer = await this.processProfileImage(file);
    const suppliedPassword = body.password !== undefined ? String(body.password).trim() : '';
    if (suppliedPassword && suppliedPassword.length < 8) {
      throw new BadRequestException('Password must be at least 8 characters long.');
    }
    const rawPassword = suppliedPassword || crypto.randomBytes(24).toString('hex');
    const passwordHash = await bcrypt.hash(rawPassword, 12);
    const groups = this.sanitizeProfileGroups(body);

    const deptName = body.department ? String(body.department).trim() : null;
    let departmentId: string | null = null;
    if (deptName) {
      const dept = await this.prisma.department.findFirst({
        where: { companyId: user.companyId, name: deptName },
        select: { id: true },
      });
      departmentId = dept?.id ?? null;
    }

    const rawSalary =
      body.basic_salary !== undefined && body.basic_salary !== '' ? Number(body.basic_salary) : 0;
    if (!Number.isFinite(rawSalary) || rawSalary < 0 || rawSalary > 100_000_000) {
      throw new BadRequestException('basic_salary must be between 0 and 100,000,000.');
    }

    const parseOptionalCalendarDate = (raw: unknown, field: string): Date | null => {
      if (raw === undefined || raw === null || String(raw).trim() === '') return null;
      const str = String(raw).trim().slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(str)) {
        throw new BadRequestException(`Invalid ${field} format. Expected YYYY-MM-DD.`);
      }
      const dt = new Date(`${str}T00:00:00.000Z`);
      if (Number.isNaN(dt.getTime()) || dt.toISOString().slice(0, 10) !== str) {
        throw new BadRequestException(`Invalid calendar ${field}.`);
      }
      return dt;
    };

    const parsedJoiningDate = parseOptionalCalendarDate(body.joining_date, 'joining_date');
    const parsedDob = parseOptionalCalendarDate(body.date_of_birth, 'date_of_birth');

    let storedAvatarKey: string | null = null;
    if (avatarBuffer) {
      const stored = await this.storage.saveAvatar(user.companyId, avatarBuffer, 'image/jpeg');
      storedAvatarKey = stored.storageKey;
    }

    let created: any;
    try {
      created = await this.prisma.employee.create({
        data: {
          companyId: user.companyId,
          departmentId,
          employeeCode,
          name: String(body.name).trim(),
          email,
          phone: body.phone ? String(body.phone).trim() : null,
          department: deptName,
          designation: body.designation ? String(body.designation).trim() : null,
          branch: body.branch ? String(body.branch).trim() : null,
          employmentType: body.employment_type || 'full_time',
          basicSalary: rawSalary,
          status: body.status || 'active',
          role: 'employee',
          passwordHash,
          joiningDate: parsedJoiningDate,
          dateOfBirth: parsedDob,
          profileImage: storedAvatarKey,
          personalProfile: groups.personal_profile ?? undefined,
          emergencyContact: groups.emergency_contact ?? undefined,
          employmentDetails: groups.employment_details ?? undefined,
          compensationDetails: groups.compensation_details ?? undefined,
          itProfile: groups.it_profile ?? undefined,
        },
      });
    } catch (err) {
      if (storedAvatarKey) {
        await this.storage.delete(storedAvatarKey);
      }
      throw err;
    }

    await this.audit.log({
      companyId: user.companyId,
      actorId: user.id,
      actorRole: user.role,
      action: 'employee.create',
      entityType: 'employee',
      entityId: created.id,
      details: { employee_code: employeeCode, email },
    });

    await this.redis?.invalidateCompanyDashboard(user.companyId);
    await this.redis?.invalidateCompanyDepartments(user.companyId);
    return this.normaliseEmployee(created, false, user);
  }

  async update(
    user: AuthenticatedUser,
    id: string,
    body: Record<string, any>,
    file?: Express.Multer.File,
  ) {
    const existing = await this.prisma.employee.findFirst({
      where: await this.resolveEmployeeWhere(user.companyId, id),
    });
    if (!existing) throw new NotFoundException('Employee not found.');

    const update: Record<string, any> = {};
    const stringMap: Array<[string, string]> = [
      ['employee_code', 'employeeCode'],
      ['name', 'name'],
      ['phone', 'phone'],
      ['department', 'department'],
      ['designation', 'designation'],
      ['branch', 'branch'],
      ['employment_type', 'employmentType'],
      ['status', 'status'],
    ];

    for (const [bodyKey, prismaKey] of stringMap) {
      if (body[bodyKey] !== undefined && String(body[bodyKey]).trim() !== '') {
        update[prismaKey] = String(body[bodyKey]).trim();
      }
    }

    if (update.department) {
      const dept = await this.prisma.department.findFirst({
        where: { companyId: user.companyId, name: update.department },
        select: { id: true },
      });
      update.departmentId = dept?.id ?? null;
    }

    const groups = this.sanitizeProfileGroups(body);
    if (groups.personal_profile) update.personalProfile = groups.personal_profile;
    if (groups.emergency_contact) update.emergencyContact = groups.emergency_contact;
    if (groups.employment_details) update.employmentDetails = groups.employment_details;
    if (groups.compensation_details) update.compensationDetails = groups.compensation_details;
    if (groups.it_profile) update.itProfile = groups.it_profile;

    if (update.employeeCode && update.employeeCode !== existing.employeeCode) {
      const dupCode = await this.prisma.employee.findFirst({
        where: {
          companyId: user.companyId,
          employeeCode: update.employeeCode,
          id: { not: existing.id },
        },
        select: { id: true },
      });
      if (dupCode) throw new ConflictException('Employee code already exists.');
    }

    if (body.email) {
      const nextEmail = String(body.email).trim().toLowerCase();
      if (nextEmail !== existing.email) {
        const [dupEmail, dupUserEmail] = await Promise.all([
          this.prisma.employee.findFirst({
            where: { companyId: user.companyId, email: nextEmail, id: { not: existing.id } },
            select: { id: true },
          }),
          this.prisma.user?.findFirst({
            where: { companyId: user.companyId, email: nextEmail },
            select: { id: true },
          }) ?? Promise.resolve(null),
        ]);
        if (dupEmail || dupUserEmail) throw new ConflictException('Email already exists.');
      }
      update.email = nextEmail;
    }
    if (body.basic_salary !== undefined && body.basic_salary !== '') {
      const sal = Number(body.basic_salary);
      if (!Number.isFinite(sal) || sal < 0 || sal > 100_000_000) {
        throw new BadRequestException('basic_salary must be between 0 and 100,000,000.');
      }
      update.basicSalary = sal;
    }
    if (body.joining_date) {
      const jd = new Date(`${String(body.joining_date).slice(0, 10)}T00:00:00.000Z`);
      if (Number.isNaN(jd.getTime())) throw new BadRequestException('Invalid joining_date.');
      update.joiningDate = jd;
    }
    if (body.date_of_birth !== undefined) {
      if (body.date_of_birth) {
        const dob = new Date(`${String(body.date_of_birth).slice(0, 10)}T00:00:00.000Z`);
        if (Number.isNaN(dob.getTime())) throw new BadRequestException('Invalid date_of_birth.');
        update.dateOfBirth = dob;
      } else {
        update.dateOfBirth = null;
      }
    }
    if (body.password && String(body.password).trim() !== '') {
      const nextPassword = String(body.password).trim();
      if (nextPassword.length < 8) {
        throw new BadRequestException('Password must be at least 8 characters long.');
      }
      update.passwordHash = await bcrypt.hash(nextPassword, 12);
    }

    let newAvatarKey: string | null = null;
    if (file) {
      const processed = await this.processProfileImage(file);
      if (processed) {
        const stored = await this.storage.saveAvatar(user.companyId, processed, 'image/jpeg');
        newAvatarKey = stored.storageKey;
        update.profileImage = newAvatarKey;
      }
    } else if (body.remove_profile_image) {
      update.profileImage = null;
    }

    if (Object.keys(update).length === 0) {
      throw new BadRequestException('No data to update.');
    }

    let updated: any;
    try {
      updated = await this.prisma.employee.update({
        where: { id: existing.id },
        data: update,
      });
    } catch (err) {
      if (newAvatarKey) {
        await this.storage.delete(newAvatarKey);
      }
      throw err;
    }

    if (
      (newAvatarKey || body.remove_profile_image) &&
      existing.profileImage &&
      existing.profileImage !== newAvatarKey
    ) {
      await this.storage.delete(existing.profileImage);
    }

    const shouldRevokeSessions =
      Boolean(update.passwordHash) ||
      Boolean(update.email && update.email !== existing.email) ||
      (update.status !== undefined && String(update.status).toLowerCase() !== 'active');

    if (shouldRevokeSessions) {
      await this.prisma.refreshToken
        .updateMany({
          where: {
            companyId: user.companyId,
            subjectId: existing.id,
            revokedAt: null,
          },
          data: { revokedAt: new Date() },
        })
        .catch(() => undefined);
      await this.redis
        ?.revokeUserTokensIssuedBefore(user.companyId, existing.id, 86400)
        .catch(() => undefined);
    }

    await this.audit.log({
      companyId: user.companyId,
      actorId: user.id,
      actorRole: user.role,
      action: 'employee.update',
      entityType: 'employee',
      entityId: existing.id,
      details: { updated_fields: Object.keys(update) },
    });

    await this.redis?.invalidateAuthActor(user.companyId, existing.id).catch(() => undefined);
    await this.redis?.invalidateCompanyDashboard(user.companyId);
    await this.redis?.invalidateCompanyDepartments(user.companyId);
    return this.normaliseEmployee(updated, false, user);
  }

  async uploadPhoto(
    user: AuthenticatedUser,
    targetIdParam: string | undefined,
    file?: Express.Multer.File,
  ) {
    if (!file) throw new BadRequestException('No image file received.');
    const processed = await this.processProfileImage(file);
    if (!processed) {
      throw new BadRequestException(
        'Invalid or unsupported image. Please upload a JPG, PNG, or WebP file under 5 MB.',
      );
    }

    const targetId = isManagementRole(user.role) && targetIdParam ? targetIdParam.trim() : user.id;

    if (isManagementRole(user.role) && !targetIdParam) {
      const existingUser = await this.prisma.user.findFirst({
        where: { id: user.id, companyId: user.companyId },
        select: { profileImage: true },
      });
      const savedAvatar = await this.storage.saveAvatar(user.companyId, processed, 'image/jpeg');
      try {
        await this.prisma.user.update({
          where: { id: user.id },
          data: { profileImage: savedAvatar.storageKey },
        });
      } catch (err) {
        await this.storage.delete(savedAvatar.storageKey);
        throw err;
      }
      if (existingUser?.profileImage && existingUser.profileImage !== savedAvatar.storageKey) {
        await this.storage.delete(existingUser.profileImage);
      }
      await this.redis?.invalidateAuthActor(user.companyId, user.id).catch(() => undefined);
    } else {
      const existing = await this.prisma.employee.findFirst({
        where: await this.resolveEmployeeWhere(user.companyId, targetId),
      });
      if (!existing) throw new NotFoundException('Employee not found.');

      const savedAvatar = await this.storage.saveAvatar(user.companyId, processed, 'image/jpeg');
      try {
        await this.prisma.employee.update({
          where: { id: existing.id },
          data: { profileImage: savedAvatar.storageKey },
        });
      } catch (err) {
        await this.storage.delete(savedAvatar.storageKey);
        throw err;
      }
      if (existing.profileImage && existing.profileImage !== savedAvatar.storageKey) {
        await this.storage.delete(existing.profileImage);
      }
      await this.redis?.invalidateAuthActor(user.companyId, existing.id).catch(() => undefined);

      const ob = await this.prisma.employeeOnboarding.findUnique({
        where: { employeeId: existing.id },
        select: { id: true, status: true, documents: true },
      });
      if (ob && !['submitted', 'verified_closed'].includes(ob.status)) {
        const docsObj = (ob.documents as Record<string, any>) || {};
        const items = Array.isArray(docsObj.items) ? [...docsObj.items] : [];
        const replacedKeys = items
          .filter((item: any) => String(item.doc_type || '').toLowerCase() === 'profile photo')
          .map((item: any) => item.storage_key)
          .filter((k: unknown): k is string => typeof k === 'string');
        const filtered = items.filter(
          (item: any) => String(item.doc_type || '').toLowerCase() !== 'profile photo',
        );
        const docId = crypto.randomUUID();
        const savedDoc = await this.storage.saveOnboardingDocument(
          user.companyId,
          existing.id,
          docId,
          'image/jpeg',
          processed,
        );
        filtered.push({
          id: docId,
          doc_type: 'Profile Photo',
          file_name: sanitizeDownloadFilename(file.originalname, 'profile-photo.jpg'),
          mime_type: 'image/jpeg',
          size_bytes: savedDoc.sizeBytes,
          storage_key: savedDoc.storageKey,
          sha256: savedDoc.sha256,
          uploaded_at: new Date().toISOString(),
        });
        try {
          await this.prisma.employeeOnboarding.update({
            where: { id: ob.id },
            data: {
              documents: {
                ...docsObj,
                items: filtered,
              } as any,
            },
          });
        } catch (err) {
          await this.storage.delete(savedDoc.storageKey);
          throw err;
        }
        await this.storage.deleteMany(replacedKeys);
      }
    }

    await this.redis?.invalidateCompanyDashboard(user.companyId);
    return { profile_image: `employees/${targetId}/avatar?v=${Date.now()}` };
  }

  async remove(user: AuthenticatedUser, id: string) {
    const existing = await this.prisma.employee.findFirst({
      where: await this.resolveEmployeeWhere(user.companyId, id),
    });
    if (!existing) throw new NotFoundException('Employee not found.');

    const ob =
      typeof this.prisma.employeeOnboarding?.findUnique === 'function'
        ? await this.prisma.employeeOnboarding
            .findUnique({
              where: { employeeId: existing.id },
              select: { documents: true },
            })
            .catch(() => null)
        : null;
    const onboardingKeys: string[] = Array.isArray((ob?.documents as any)?.items)
      ? (ob!.documents as any).items
          .map((item: any) => item?.storage_key)
          .filter((k: unknown): k is string => typeof k === 'string')
      : [];

    await this.prisma.refreshToken
      .updateMany({
        where: { companyId: user.companyId, subjectId: existing.id, revokedAt: null },
        data: { revokedAt: new Date() },
      })
      .catch(() => undefined);
    await this.redis
      ?.revokeUserTokensIssuedBefore(user.companyId, existing.id, 86400)
      .catch(() => undefined);
    await this.prisma.employee.delete({ where: { id: existing.id } });
    await this.storage.deleteMany([existing.profileImage, ...onboardingKeys]);
    await this.audit.log({
      companyId: user.companyId,
      actorId: user.id,
      actorRole: user.role,
      action: 'employee.delete',
      entityType: 'employee',
      entityId: existing.id,
      details: { employee_code: existing.employeeCode, email: existing.email },
    });
    await this.redis?.invalidateCompanyDashboard(user.companyId);
    await this.redis?.invalidateCompanyDepartments(user.companyId);
  }
}
