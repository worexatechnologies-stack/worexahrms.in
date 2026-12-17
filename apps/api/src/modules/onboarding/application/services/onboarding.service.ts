import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as bcrypt from 'bcryptjs';
import * as crypto from 'crypto';
import sharp from 'sharp';
import { PrismaService } from '../../../../infrastructure/database/prisma.service';
import { RedisService } from '../../../../infrastructure/cache/redis.service';
import { AuditService } from '../../../../infrastructure/logging/audit.service';
import { MailService } from '../../../../infrastructure/mail/mail.service';
import {
  FileStorageService,
  parseDataUrl,
} from '../../../../infrastructure/storage/file-storage.service';
import { NotificationsService } from '../../../notifications/application/services/notifications.service';
import { AuthenticatedUser, isManagementRole } from '../../../../core/decorators/current-user.decorator';
import { formatDateIst } from '../../../../shared/utils/response.util';
import {
  detectVerifiedMime,
  sanitizeDownloadFilename,
} from '../../../../shared/utils/file-signature.util';
import {
  hmacSha256Hex,
  resolveServerHmacSecret,
} from '../../../../shared/utils/crypto-token.util';
import { sanitizeStructuredPayload } from '../../../../core/utils/payload-sanitizer.util';

export const ONBOARDING_SECTION_KEYS = [
  'personal_employment',
  'bank_statutory',
  'family_nomination',
  'documents',
] as const;

export type OnboardingSectionKey = (typeof ONBOARDING_SECTION_KEYS)[number];

export interface OnboardingFormConfig {
  sections: Record<OnboardingSectionKey, boolean>;
  requiredDocuments: string[];
  instructions?: string;
}

export const INTERN_REQUIRED_DOCS = [
  'Profile Photo',
  'Aadhaar Photo',
  'PAN Photo',
];

export const INTERN_OPTIONAL_DOCS = [
  'Certificates',
];

export const PERMANENT_REQUIRED_DOCS = [
  'Profile Photo',
  'Aadhaar Photo',
  'PAN Photo',
  'Relieving & Experience Letter',
];

export const DEFAULT_FORM_CONFIG: OnboardingFormConfig = {
  sections: {
    personal_employment: true,
    bank_statutory: true,
    family_nomination: true,
    documents: true,
  },
  requiredDocuments: [...PERMANENT_REQUIRED_DOCS],
  instructions: '',
};

const ALLOWED_DOC_MIMES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
]);

@Injectable()
export class OnboardingService {
  private fallbackStorage?: FileStorageService;

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
    private readonly mailService: MailService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
    @Optional() private readonly redis?: RedisService,
    @Optional() private readonly fileStorage?: FileStorageService,
  ) {}

  private get storage(): FileStorageService {
    if (this.fileStorage) return this.fileStorage;
    if (!this.fallbackStorage) {
      this.fallbackStorage = new FileStorageService(this.configService);
    }
    return this.fallbackStorage;
  }

  private webOrigin(): string {
    const raw =
      this.configService.get<string>('WEB_URL')?.trim() || 'http://localhost:3000';
    return raw.replace(/\/+$/, '');
  }

  private hashToken(rawToken: string): string {
    const secret = resolveServerHmacSecret(this.configService, [
      'ONBOARDING_TOKEN_SECRET',
      'JWT_ACCESS_SECRET',
    ]);
    return hmacSha256Hex(secret, 'onboarding-token', rawToken);
  }

  private parseCalendarDateOnly(raw: unknown, fieldLabel = 'date'): Date | null {
    const str = String(raw || '').trim();
    if (!str) return null;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(str)) {
      throw new BadRequestException(`Invalid ${fieldLabel} format. Expected YYYY-MM-DD.`);
    }
    const dt = new Date(`${str}T00:00:00.000Z`);
    if (Number.isNaN(dt.getTime()) || dt.toISOString().slice(0, 10) !== str) {
      throw new BadRequestException(`Invalid calendar ${fieldLabel}.`);
    }
    return dt;
  }

  private parseCalendarDateSafe(raw: unknown): Date | null {
    const str = String(raw || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(str)) return null;
    const dt = new Date(`${str}T00:00:00.000Z`);
    if (Number.isNaN(dt.getTime()) || dt.toISOString().slice(0, 10) !== str) return null;
    return dt;
  }

  private docsForEmploymentType(employmentType?: string): string[] {
    return String(employmentType || '').toLowerCase() === 'intern'
      ? [...INTERN_REQUIRED_DOCS]
      : [...PERMANENT_REQUIRED_DOCS];
  }

  private normalizeFormConfig(raw: any, employmentType?: string): OnboardingFormConfig {
    const s = raw?.sections && typeof raw.sections === 'object' ? raw.sections : {};
    const fallbackDocs = this.docsForEmploymentType(employmentType);
    const docs = Array.isArray(raw?.requiredDocuments)
      ? raw.requiredDocuments.map((d: any) => String(d || '').trim()).filter(Boolean)
      : fallbackDocs;

    return {
      sections: {
        personal_employment: s.personal_employment !== false,
        bank_statutory: s.bank_statutory !== false,
        family_nomination: s.family_nomination !== false,
        documents: s.documents !== false,
      },
      requiredDocuments: docs.length ? docs : fallbackDocs,
      instructions: raw?.instructions ? String(raw.instructions).trim() : '',
    };
  }

  private defaultSectionReviews(
    existing?: any,
    statusValue: 'pending' | 'approved' | 'rejected' = 'pending',
  ) {
    const out: Record<string, { status: string; remarks: string }> = {};
    for (const key of ONBOARDING_SECTION_KEYS) {
      const prev = existing?.[key];
      out[key] = {
        status: prev?.status || statusValue,
        remarks: prev?.remarks || '',
      };
    }
    return out;
  }

  private sanitizeDocumentsForResponse(documents: any) {
    const items = Array.isArray(documents?.items)
      ? documents.items.map((item: any) => ({
          id: item.id,
          doc_type: item.doc_type,
          file_name: item.file_name,
          mime_type: item.mime_type,
          size_bytes: item.size_bytes,
          uploaded_at: item.uploaded_at,
          has_file: Boolean(item.storage_key || item.data_url),
        }))
      : [];

    return {
      items,
      policy_acknowledged: Boolean(documents?.policy_acknowledged),
      declaration_accepted: Boolean(documents?.declaration_accepted),
    };
  }

  private prefillFromEmployee(emp: any) {
    const p = emp.personalProfile || {};
    const ec = emp.emergencyContact || {};
    const ed = emp.employmentDetails || {};
    const cd = emp.compensationDetails || {};

    return {
      job_assignment: {
        employee_code: emp.employeeCode,
        department: emp.department || '',
        designation: emp.designation || '',
        joining_date: formatDateIst(emp.joiningDate) || '',
        reporting_manager: emp.reportingManager || ed.manager_name || '',
        work_mode: ed.work_mode || 'office',
        branch: emp.branch || '',
        shift: emp.shift || ed.shift || '',
        probation_end_date: ed.probation_end_date || '',
        employment_type: emp.employmentType || 'full_time',
      },
      personal_info: {
        preferred_name: p.preferred_name || emp.name || '',
        date_of_birth: formatDateIst(emp.dateOfBirth) || '',
        gender: p.gender || '',
        nationality: p.nationality || 'Indian',
        marital_status: p.marital_status || '',
        blood_group: p.blood_group || '',
        personal_email: p.personal_email || '',
        work_email: p.work_email || emp.email || '',
        phone: emp.phone || '',
        present_address_line_1: p.present_address_line_1 || p.address_line_1 || '',
        present_city: p.present_city || p.city || '',
        present_state: p.present_state || p.state || '',
        present_postal_code: p.present_postal_code || p.postal_code || '',
        present_country: p.present_country || p.country || 'India',
        same_as_present: Boolean(p.same_as_present),
        permanent_address_line_1: p.permanent_address_line_1 || p.address_line_1 || '',
        permanent_city: p.permanent_city || p.city || '',
        permanent_state: p.permanent_state || p.state || '',
        permanent_postal_code: p.permanent_postal_code || p.postal_code || '',
        permanent_country: p.permanent_country || p.country || 'India',
        address_line_1: p.address_line_1 || p.present_address_line_1 || '',
        address_line_2: p.address_line_2 || '',
        city: p.city || p.present_city || '',
        state: p.state || p.present_state || '',
        postal_code: p.postal_code || p.present_postal_code || '',
        country: p.country || p.present_country || 'India',
        emergency_contact_name: ec.name || '',
        emergency_contact_relationship: ec.relationship || '',
        emergency_contact_phone: ec.phone || '',
      },
      bank_statutory: {
        aadhaar_number: p.aadhaar_number || cd.aadhaar_number || '',
        pan_number: cd.pan_number || '',
        bank_account_name: cd.bank_account_name || emp.name || '',
        bank_name: cd.bank_name || '',
        bank_account: cd.bank_account || '',
        bank_ifsc: cd.bank_ifsc || '',
        uan: cd.uan || '',
        pf_nominee_name: cd.pf_nominee_name || '',
      },
    };
  }

  private normalizeOnboarding(emp: any, rec: any | null) {
    const prefill = this.prefillFromEmployee(emp);
    const empType = emp.employmentType || 'full_time';

    if (!rec) {
      return {
        id: null,
        employee_id: emp.id,
        employee_code: emp.employeeCode,
        name: emp.name,
        email: emp.email,
        employee_status: emp.status || 'active',
        phone: emp.phone || '',
        department: emp.department || '',
        designation: emp.designation || '',
        employment_type: empType,
        joining_date: formatDateIst(emp.joiningDate),
        reporting_manager: emp.reportingManager || '',
        status: 'not_started',
        form_config: {
          ...DEFAULT_FORM_CONFIG,
          requiredDocuments: this.docsForEmploymentType(empType),
        },
        job_assignment: prefill.job_assignment,
        personal_info: prefill.personal_info,
        bank_statutory: prefill.bank_statutory,
        family_nomination: { members: [] },
        documents: { items: [], policy_acknowledged: false, declaration_accepted: false },
        section_reviews: this.defaultSectionReviews(),
        review_remarks: '',
        welcome_email_sent_at: null,
        initiated_at: null,
        password_set_at: null,
        submitted_at: null,
        resubmitted_at: null,
        reviewed_at: null,
        verified_at: null,
      };
    }

    return {
      id: rec.id,
      employee_id: emp.id,
      applicant_id: rec.applicantId || null,
      employee_code: emp.employeeCode,
      name: emp.name,
      email: emp.email,
      employee_status: emp.status || 'active',
      phone: emp.phone || '',
      department: emp.department || '',
      designation: emp.designation || '',
      joining_date: formatDateIst(emp.joiningDate),
      employment_type: rec.jobAssignment?.employment_type || emp.employmentType || 'full_time',
      reporting_manager: emp.reportingManager || prefill.job_assignment.reporting_manager,
      status: rec.status,
      form_config: this.normalizeFormConfig(rec.formConfig, rec.jobAssignment?.employment_type || emp.employmentType),
      job_assignment: { ...prefill.job_assignment, ...(rec.jobAssignment || {}) },
      personal_info: { ...prefill.personal_info, ...(rec.personalInfo || {}) },
      bank_statutory: { ...prefill.bank_statutory, ...(rec.bankStatutory || {}) },
      family_nomination: rec.familyNomination || { members: [] },
      documents: this.sanitizeDocumentsForResponse(rec.documents),
      section_reviews: this.defaultSectionReviews(rec.sectionReviews),
      review_remarks: rec.reviewRemarks || '',
      welcome_email_sent_at: rec.welcomeEmailSentAt?.toISOString() ?? null,
      initiated_at: rec.initiatedAt?.toISOString() ?? null,
      initiated_by: rec.initiatedBy || null,
      password_set_at: rec.passwordSetAt?.toISOString() ?? null,
      submitted_at: rec.submittedAt?.toISOString() ?? null,
      resubmitted_at: rec.resubmittedAt?.toISOString() ?? null,
      reviewed_at: rec.reviewedAt?.toISOString() ?? null,
      reviewed_by: rec.reviewedBy || null,
      verified_at: rec.verifiedAt?.toISOString() ?? null,
      verified_by: rec.verifiedBy || null,
      created_at: rec.createdAt?.toISOString() ?? null,
      updated_at: rec.updatedAt?.toISOString() ?? null,
    };
  }

  private async createSetupToken(onboardingId: string): Promise<string> {
    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = this.hashToken(rawToken);
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
    const setupUrl = `${this.webOrigin()}/set-password?token=${rawToken}`;

    await this.prisma.employeeOnboarding.update({
      where: { id: onboardingId },
      data: {
        setupTokenHash: tokenHash,
        setupTokenExpiresAt: expiresAt,
      },
    });

    return setupUrl;
  }

  private async sendWelcomeEmailWithUrl(
    onboardingId: string,
    emp: any,
    companyName: string,
    setupUrl: string,
    targetEmail?: string,
  ): Promise<{ setupUrl: string; emailSent: boolean; emailError: string | null; sentTo: string }> {
    const recipient = String(targetEmail || emp.email || '').trim().toLowerCase();
    if (!recipient || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) {
      throw new BadRequestException('Please enter a valid recipient email address.');
    }

    let emailSent = false;
    let emailError: string | null = null;
    try {
      await this.mailService.sendOnboardingWelcomeEmail({
        to: recipient,
        name: emp.name,
        companyName,
        employeeCode: emp.employeeCode,
        designation: emp.designation,
        joiningDate: formatDateIst(emp.joiningDate),
        setupUrl,
      });
      emailSent = true;
      await this.prisma.employeeOnboarding.update({
        where: { id: onboardingId },
        data: { welcomeEmailSentAt: new Date() },
      });
    } catch (err: any) {
      emailError = err?.message || 'Unable to deliver welcome email.';
    }

    return { setupUrl, emailSent, emailError, sentTo: recipient };
  }

  async getHrDashboard(user: AuthenticatedUser) {
    const [employees, onboardings, applicants] = await Promise.all([
      this.prisma.employee.findMany({
        where: {
          companyId: user.companyId,
          status: { equals: 'active', mode: 'insensitive' },
        },
        orderBy: [{ createdAt: 'desc' }, { employeeCode: 'asc' }],
      }),
      this.prisma.employeeOnboarding.findMany({
        where: { companyId: user.companyId },
      }),
      this.prisma.applicant.findMany({
        where: {
          companyId: user.companyId,
          stage: { in: ['offer', 'offered', 'hired'] },
        },
        orderBy: { appliedAt: 'desc' },
      }),
    ]);

    const onbMap = new Map(onboardings.map((o) => [o.employeeId, o]));
    const empEmails = new Set(employees.map((e) => e.email.toLowerCase()));

    const records = employees.map((emp) =>
      this.normalizeOnboarding(emp, onbMap.get(emp.id) || null),
    );

    const pendingCandidates = applicants
      .filter((a) => !a.email || !empEmails.has(a.email.toLowerCase()))
      .map((a) => ({
        id: a.id,
        candidate_name: a.candidateName,
        email: a.email || '',
        phone: a.phone || '',
        position: a.position || '',
        department: a.department || 'Engineering',
        employment_type: a.employmentType || 'full_time',
        stage: a.stage,
      }));

    const counts: Record<string, number> = {
      total: records.length,
      not_started: 0,
      invited: 0,
      ess_in_progress: 0,
      submitted: 0,
      changes_requested: 0,
      verified_closed: 0,
      pending_candidates: pendingCandidates.length,
    };

    for (const r of records) {
      counts[r.status] = (counts[r.status] || 0) + 1;
    }

    return {
      records,
      pending_candidates: pendingCandidates,
      stats: counts,
    };
  }

  private async upsertOnboardingAndToken(
    user: AuthenticatedUser,
    body: Record<string, any>,
  ) {
    const company = await this.prisma.company.findUnique({
      where: { id: user.companyId },
      select: { id: true, name: true },
    });
    if (!company) throw new NotFoundException('Company not found.');

    const job = body.job_assignment && typeof body.job_assignment === 'object' ? body.job_assignment : {};
    const formConfig = this.normalizeFormConfig(body.form_config);

    let emp: any = null;
    if (body.employee_id) {
      emp = await this.prisma.employee.findFirst({
        where: { id: String(body.employee_id), companyId: user.companyId },
      });
      if (!emp) throw new NotFoundException('Employee record not found.');
      if (String(emp.status || '').toLowerCase() !== 'active') {
        throw new BadRequestException('Cannot initiate onboarding for an inactive employee.');
      }

      const deptName = (job.department ?? emp.department ?? '').trim() || null;
      let departmentId = emp.departmentId;
      if (deptName) {
        const dept = await this.prisma.department.findFirst({
          where: { companyId: user.companyId, name: deptName },
          select: { id: true },
        });
        departmentId = dept?.id ?? null;
      }

      const mergedEd = {
        ...(typeof emp.employmentDetails === 'object' && emp.employmentDetails ? emp.employmentDetails : {}),
        manager_name: job.reporting_manager ?? emp.reportingManager ?? '',
        work_mode: job.work_mode || 'office',
        probation_end_date: job.probation_end_date || '',
        shift: job.shift || emp.shift || '',
      };

      emp = await this.prisma.employee.update({
        where: { id: emp.id },
        data: {
          department: deptName,
          departmentId,
          designation: job.designation ? String(job.designation).trim() : emp.designation,
          branch: job.branch ? String(job.branch).trim() : emp.branch,
          shift: job.shift ? String(job.shift).trim() : emp.shift,
          reportingManager: job.reporting_manager ? String(job.reporting_manager).trim() : emp.reportingManager,
          employmentType: job.employment_type || emp.employmentType,
          joiningDate:
            this.parseCalendarDateOnly(job.joining_date, 'joining date') ?? emp.joiningDate,
          employmentDetails: mergedEd,
        },
      });
    } else {
      const empInput = body.employee && typeof body.employee === 'object' ? body.employee : {};
      const name = String(empInput.name || '').trim();
      const email = String(empInput.email || '').trim().toLowerCase();
      const employeeCode = String(job.employee_code || empInput.employee_code || '').trim();
      const joiningDate = String(job.joining_date || empInput.joining_date || '').trim();

      if (!name || !email || !employeeCode || !joiningDate) {
        throw new BadRequestException(
          'Employee name, work email, employee code, and joining date are required.',
        );
      }
      const parsedJoiningDate = this.parseCalendarDateOnly(joiningDate, 'joining date');
      if (!parsedJoiningDate) {
        throw new BadRequestException('Invalid joining date.');
      }

      const [dupCode, dupEmail] = await Promise.all([
        this.prisma.employee.findFirst({
          where: { companyId: user.companyId, employeeCode },
        }),
        this.prisma.employee.findFirst({
          where: { companyId: user.companyId, email },
        }),
      ]);
      if (dupCode) throw new ConflictException('Employee code already exists.');
      if (dupEmail) throw new ConflictException('Employee email already exists.');

      const deptName = (job.department || empInput.department || '').trim() || null;
      let departmentId: string | null = null;
      if (deptName) {
        const dept = await this.prisma.department.findFirst({
          where: { companyId: user.companyId, name: deptName },
          select: { id: true },
        });
        departmentId = dept?.id ?? null;
      }

      const tempPasswordHash = await bcrypt.hash(crypto.randomBytes(24).toString('hex'), 12);
      emp = await this.prisma.employee.create({
        data: {
          companyId: user.companyId,
          departmentId,
          employeeCode,
          name,
          email,
          phone: empInput.phone ? String(empInput.phone).trim() : null,
          department: deptName,
          designation: job.designation ? String(job.designation).trim() : empInput.designation || null,
          branch: job.branch ? String(job.branch).trim() : null,
          shift: job.shift ? String(job.shift).trim() : null,
          reportingManager: job.reporting_manager ? String(job.reporting_manager).trim() : null,
          employmentType: job.employment_type || empInput.employment_type || 'full_time',
          basicSalary: Number(empInput.basic_salary ?? 0) || 0,
          status: 'active',
          role: 'employee',
          passwordHash: tempPasswordHash,
          joiningDate: parsedJoiningDate,
          employmentDetails: {
            manager_name: job.reporting_manager || '',
            work_mode: job.work_mode || 'office',
            probation_end_date: job.probation_end_date || '',
            shift: job.shift || '',
          },
        },
      });

      if (body.applicant_id) {
        await this.prisma.applicant
          .updateMany({
            where: { id: String(body.applicant_id), companyId: user.companyId },
            data: { stage: 'hired' },
          })
          .catch(() => undefined);
      }
    }

    const prefill = this.prefillFromEmployee(emp);
    const mergedJobAssignment = { ...prefill.job_assignment, ...job };
    const existing = await this.prisma.employeeOnboarding.findUnique({
      where: { employeeId: emp.id },
    });

    const now = new Date();
    const onboarding = existing
      ? await this.prisma.employeeOnboarding.update({
          where: { id: existing.id },
          data: {
            applicantId: body.applicant_id || existing.applicantId,
            status: existing.passwordSetAt ? 'ess_in_progress' : 'invited',
            formConfig: formConfig as any,
            jobAssignment: mergedJobAssignment as any,
            initiatedAt: existing.initiatedAt || now,
            initiatedBy: existing.initiatedBy || user.name,
            sectionReviews: this.defaultSectionReviews(existing.sectionReviews) as any,
          },
        })
      : await this.prisma.employeeOnboarding.create({
          data: {
            companyId: user.companyId,
            employeeId: emp.id,
            applicantId: body.applicant_id || null,
            status: 'invited',
            formConfig: formConfig as any,
            jobAssignment: mergedJobAssignment as any,
            personalInfo: prefill.personal_info as any,
            bankStatutory: prefill.bank_statutory as any,
            familyNomination: { members: [] } as any,
            documents: { items: [], policy_acknowledged: false, declaration_accepted: false } as any,
            sectionReviews: this.defaultSectionReviews() as any,
            initiatedAt: now,
            initiatedBy: user.name,
          },
        });

    const setupUrl = await this.createSetupToken(onboarding.id);
    return { company, emp, onboarding, setupUrl };
  }

  async generateOnboardingLink(user: AuthenticatedUser, body: Record<string, any>) {
    const { company, emp, onboarding, setupUrl } = await this.upsertOnboardingAndToken(
      user,
      body,
    );

    await this.notifications
      .notifyEmployee(
        user.companyId,
        emp.id,
        'Onboarding Initiated',
        `Welcome to ${company.name}! Open My Onboarding to complete your forms and documents.`,
        'info',
        { eventType: 'onboarding.initiated', sourceRequestId: onboarding.id },
      )
      .catch(() => undefined);

    await this.audit.log({
      companyId: user.companyId,
      actorId: user.id,
      actorRole: user.role,
      action: 'onboarding.generate_link',
      entityType: 'employee_onboarding',
      entityId: onboarding.id,
      details: { employee_id: emp.id, email: emp.email },
    });

    const fresh = await this.prisma.employeeOnboarding.findUnique({
      where: { id: onboarding.id },
    });

    return {
      onboarding: this.normalizeOnboarding(emp, fresh),
      setup_url: setupUrl,
      default_email: emp.email,
    };
  }

  async sendLinkToEmail(
    user: AuthenticatedUser,
    id: string,
    targetEmail?: string,
    existingSetupUrl?: string,
  ) {
    const rec = await this.prisma.employeeOnboarding.findFirst({
      where: { id, companyId: user.companyId },
      include: { employee: true, company: true },
    });
    if (!rec) throw new NotFoundException('Onboarding record not found.');

    // Reuse the active generated link only if its origin matches webOrigin() and token is still valid
    let setupUrl = '';
    if (existingSetupUrl) {
      try {
        const parsed = new URL(String(existingSetupUrl));
        const expectedOrigin = new URL(this.webOrigin()).origin;
        const m = parsed.search.match(/[?&]token=([a-f0-9]+)/i);
        const raw = m?.[1];
        if (
          parsed.origin === expectedOrigin &&
          raw &&
          rec.setupTokenHash === this.hashToken(raw) &&
          rec.setupTokenExpiresAt &&
          rec.setupTokenExpiresAt > new Date()
        ) {
          setupUrl = `${this.webOrigin()}/set-password?token=${raw}`;
        }
      } catch {
        // Ignore malformed setup URLs and generate a fresh server-anchored link
      }
    }
    if (!setupUrl) {
      setupUrl = await this.createSetupToken(rec.id);
    }

    const result = await this.sendWelcomeEmailWithUrl(
      rec.id,
      rec.employee,
      rec.company.name,
      setupUrl,
      targetEmail,
    );

    await this.audit.log({
      companyId: user.companyId,
      actorId: user.id,
      actorRole: user.role,
      action: 'onboarding.send_link_email',
      entityType: 'employee_onboarding',
      entityId: rec.id,
      details: { sent_to: result.sentTo, email_sent: result.emailSent },
    });

    const fresh = await this.prisma.employeeOnboarding.findUnique({ where: { id: rec.id } });
    return {
      onboarding: this.normalizeOnboarding(rec.employee, fresh),
      setup_url: result.setupUrl,
      email_sent: result.emailSent,
      email_error: result.emailError,
      sent_to: result.sentTo,
    };
  }

  async initiateOnboarding(user: AuthenticatedUser, body: Record<string, any>) {
    const { company, emp, onboarding, setupUrl } = await this.upsertOnboardingAndToken(
      user,
      body,
    );

    const { emailSent, emailError } = await this.sendWelcomeEmailWithUrl(
      onboarding.id,
      emp,
      company.name,
      setupUrl,
      body.recipient_email,
    );

    await this.notifications
      .notifyEmployee(
        user.companyId,
        emp.id,
        'Onboarding Initiated',
        `Welcome to ${company.name}! Open My Onboarding to complete your forms and documents.`,
        'info',
        { eventType: 'onboarding.initiated', sourceRequestId: onboarding.id },
      )
      .catch(() => undefined);

    await this.audit.log({
      companyId: user.companyId,
      actorId: user.id,
      actorRole: user.role,
      action: 'onboarding.initiate',
      entityType: 'employee_onboarding',
      entityId: onboarding.id,
      details: { employee_id: emp.id, email: emp.email, email_sent: emailSent },
    });

    const fresh = await this.prisma.employeeOnboarding.findUnique({
      where: { id: onboarding.id },
    });

    return {
      onboarding: this.normalizeOnboarding(emp, fresh),
      setup_url: setupUrl,
      email_sent: emailSent,
      email_error: emailError,
    };
  }

  async resendWelcomeEmail(user: AuthenticatedUser, id: string, targetEmail?: string) {
    return this.sendLinkToEmail(user, id, targetEmail);
  }

  // ── OPEN SELF-ONBOARDING INVITE LINKS (HR generates link -> Employee creates HRMS account) ──

  private async sanitizeProfilePhotoBuffer(buffer: Buffer): Promise<Buffer> {
    try {
      return await sharp(buffer, { limitInputPixels: 25_000_000 })
        .rotate()
        .resize(512, 512, { fit: 'inside', withoutEnlargement: true })
        .jpeg({ quality: 88 })
        .toBuffer();
    } catch {
      throw new BadRequestException('Profile Photo is not a valid raster image.');
    }
  }

  private async nextSequentialEmployeeCode(companyId: string, tx?: any): Promise<string> {
    const db = tx || this.prisma;
    if (tx && typeof tx.$executeRaw === 'function') {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`emp_code:${companyId}`}))`;
    }
    const rows = await db.employee.findMany({
      where: { companyId },
      select: { employeeCode: true },
    });
    let maxNum = 100;
    for (const r of rows) {
      const m = String(r.employeeCode || '').match(/(\d+)$/);
      if (m) {
        const n = Number(m[1]);
        if (!Number.isNaN(n) && n > maxNum) maxNum = n;
      }
    }
    return `EMP${maxNum + 1}`;
  }

  async generateOpenInviteLink(user: AuthenticatedUser, body: Record<string, any> = {}) {
    const formConfig = this.normalizeFormConfig(body?.form_config);
    const rawRecipient = body?.recipient_email ? String(body.recipient_email).trim().toLowerCase() : '';
    if (rawRecipient && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawRecipient)) {
      throw new BadRequestException('Please enter a valid recipient email address.');
    }

    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = this.hashToken(rawToken);
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
    const setupUrl = `${this.webOrigin()}/set-password?invite=${rawToken}`;

    const invite = await this.prisma.onboardingInvite.create({
      data: {
        companyId: user.companyId,
        tokenHash,
        ...(rawRecipient ? { recipientEmail: rawRecipient } : {}),
        formConfig: formConfig as any,
        createdBy: user.name,
        expiresAt,
      },
    });

    await this.audit.log({
      companyId: user.companyId,
      actorId: user.id,
      actorRole: user.role,
      action: 'onboarding.generate_invite_link',
      entityType: 'onboarding_invite',
      entityId: invite.id,
    });

    return {
      invite_id: invite.id,
      setup_url: setupUrl,
      expires_at: expiresAt.toISOString(),
    };
  }

  async sendInviteEmail(
    user: AuthenticatedUser,
    inviteId: string,
    targetEmail: string,
    existingSetupUrl?: string,
  ) {
    const recipient = String(targetEmail || '').trim().toLowerCase();
    if (!recipient || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) {
      throw new BadRequestException('Please enter a valid recipient email address.');
    }

    const invite = await this.prisma.onboardingInvite.findFirst({
      where: { id: inviteId, companyId: user.companyId },
      include: { company: true },
    });
    if (!invite) throw new NotFoundException('Onboarding invite link not found.');
    if (invite.usedAt) {
      throw new BadRequestException('This onboarding invite link has already been used by an employee.');
    }

    let setupUrl = '';
    if (existingSetupUrl) {
      try {
        const parsed = new URL(String(existingSetupUrl));
        const expectedOrigin = new URL(this.webOrigin()).origin;
        const m = parsed.search.match(/[?&]invite=([a-f0-9]+)/i);
        const raw = m?.[1];
        if (
          parsed.origin === expectedOrigin &&
          raw &&
          invite.tokenHash === this.hashToken(raw) &&
          invite.expiresAt > new Date()
        ) {
          setupUrl = `${this.webOrigin()}/set-password?invite=${raw}`;
        }
      } catch {
        // Ignore malformed setup URLs and issue a fresh server-anchored link
      }
    }

    if (!setupUrl) {
      const rawToken = crypto.randomBytes(32).toString('hex');
      const tokenHash = this.hashToken(rawToken);
      const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
      setupUrl = `${this.webOrigin()}/set-password?invite=${rawToken}`;
      await this.prisma.onboardingInvite.update({
        where: { id: invite.id },
        data: { tokenHash, expiresAt, recipientEmail: recipient },
      });
    } else if (invite.recipientEmail !== recipient) {
      await this.prisma.onboardingInvite.update({
        where: { id: invite.id },
        data: { recipientEmail: recipient },
      });
    }

    let emailSent = false;
    let emailError: string | null = null;
    try {
      await this.mailService.sendOnboardingWelcomeEmail({
        to: recipient,
        name: recipient.split('@')[0],
        companyName: invite.company.name,
        employeeCode: 'Auto-assigned on registration',
        designation: 'New Hire',
        joiningDate: 'Confirmed by you on setup',
        setupUrl,
      });
      emailSent = true;
      await this.prisma.onboardingInvite.update({
        where: { id: invite.id },
        data: { sentAt: new Date() },
      });
    } catch (err: any) {
      emailError = err?.message || 'Unable to deliver welcome email.';
    }

    await this.audit.log({
      companyId: user.companyId,
      actorId: user.id,
      actorRole: user.role,
      action: 'onboarding.send_invite_email',
      entityType: 'onboarding_invite',
      entityId: invite.id,
      details: { sent_to: recipient, email_sent: emailSent },
    });

    return {
      invite_id: invite.id,
      sent_to: recipient,
      setup_url: setupUrl,
      email_sent: emailSent,
      email_error: emailError,
    };
  }

  async validateInviteToken(rawToken: string) {
    const token = String(rawToken || '').trim();
    if (!token) throw new BadRequestException('Onboarding invite token is required.');

    const invite = await this.prisma.onboardingInvite.findFirst({
      where: {
        tokenHash: this.hashToken(token),
        usedAt: null,
        expiresAt: { gt: new Date() },
      },
      include: {
        company: { select: { id: true, name: true, slug: true } },
      },
    });
    if (!invite) {
      throw new BadRequestException(
        'This onboarding link is invalid, expired, or has already been claimed. Please contact HR.',
      );
    }

    const [departments, suggestedCode] = await Promise.all([
      this.prisma.department.findMany({
        where: { companyId: invite.companyId },
        orderBy: { name: 'asc' },
        select: { name: true },
      }),
      this.nextSequentialEmployeeCode(invite.companyId),
    ]);

    return {
      company_name: invite.company.name,
      company_slug: invite.company.slug,
      recipient_email: invite.recipientEmail || '',
      departments: departments.map((d) => d.name),
      suggested_employee_code: suggestedCode,
    };
  }

  private static readonly INVITE_FILE_FIELD_TO_DOC_TYPE: Record<string, string> = {
    profile_photo: 'Profile Photo',
    aadhaar_photo: 'Aadhaar Photo',
    pan_photo: 'PAN Photo',
    certificates: 'Certificates',
    relieving_experience_letter: 'Relieving & Experience Letter',
  };

  async claimOnboardingInvite(
    body: Record<string, any>,
    files: Express.Multer.File[] = [],
  ) {
    const token = String(body.token || '').trim();
    const name = String(body.name || '').trim().slice(0, 150);
    const workEmail = String(body.work_email || body.email || '').trim().toLowerCase().slice(0, 254);
    const personalEmail = String(body.personal_email || '').trim().toLowerCase().slice(0, 254);
    const phone = String(body.phone || '').trim().slice(0, 50);
    const department = String(body.department || '').trim().slice(0, 120);
    const designation = String(body.designation || '').trim().slice(0, 120);
    const requestedEmpType =
      String(body.employment_type || 'full_time').toLowerCase() === 'intern'
        ? 'intern'
        : 'full_time';
    const joiningDateStr =
      String(body.joining_date || '').trim() || new Date().toISOString().slice(0, 10);
    const joiningDateObj = this.parseCalendarDateOnly(joiningDateStr, 'joining date');
    if (!joiningDateObj) {
      throw new BadRequestException('Invalid joining date.');
    }
    const password = String(body.password || '').trim();

    const pInput = sanitizeStructuredPayload(
      body.personal_info && typeof body.personal_info === 'object' ? body.personal_info : {},
      { maxDepth: 4, maxKeys: 60, maxArrayLength: 20, maxStringLength: 1000 },
    );
    const bInput = sanitizeStructuredPayload(
      body.bank_statutory && typeof body.bank_statutory === 'object' ? body.bank_statutory : {},
      { maxDepth: 3, maxKeys: 30, maxArrayLength: 10, maxStringLength: 200 },
    );
    const fInput = sanitizeStructuredPayload(
      body.family_nomination && typeof body.family_nomination === 'object'
        ? body.family_nomination
        : { members: [] },
      { maxDepth: 4, maxKeys: 40, maxArrayLength: 25, maxStringLength: 300 },
    );

    if (!token) throw new BadRequestException('Onboarding invite token is required.');
    if (!name) throw new BadRequestException('Please enter your full name.');
    if (!phone) throw new BadRequestException('Please enter your mobile number.');
    if (!workEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(workEmail)) {
      throw new BadRequestException('Please enter a valid work email address (Worexa HRMS Login ID).');
    }
    if (!personalEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(personalEmail)) {
      throw new BadRequestException('Please enter a valid personal email address.');
    }
    if (password.length < 8) {
      throw new BadRequestException('Password must be at least 8 characters long.');
    }

    const invite = await this.prisma.onboardingInvite.findFirst({
      where: {
        tokenHash: this.hashToken(token),
        usedAt: null,
        expiresAt: { gt: new Date() },
      },
      include: { company: true },
    });
    if (!invite) {
      throw new BadRequestException(
        'This onboarding link is invalid, expired, or has already been claimed.',
      );
    }

    const pinnedEmpTypeRaw = (invite.formConfig as any)?.employment_type;
    const employmentType =
      pinnedEmpTypeRaw === 'intern' || pinnedEmpTypeRaw === 'full_time'
        ? pinnedEmpTypeRaw
        : requestedEmpType;
    const isIntern = employmentType === 'intern';

    if (invite.recipientEmail) {
      const expectedRecipient = invite.recipientEmail.trim().toLowerCase();
      if (workEmail !== expectedRecipient) {
        throw new ForbiddenException(
          'This onboarding invite is restricted to the invited recipient email address.',
        );
      }
    }

    const aadhaarNumber = String(bInput.aadhaar_number || '').trim();
    const panNumber = String(bInput.pan_number || '').trim().toUpperCase();
    if (!aadhaarNumber || !panNumber) {
      throw new BadRequestException('Please enter both your Aadhaar number and PAN number.');
    }

    const presentAddr = String(
      pInput.present_address_line_1 || pInput.address_line_1 || '',
    ).trim();
    const sameAsPresent = Boolean(pInput.same_as_present);
    const permanentAddr = sameAsPresent
      ? presentAddr
      : String(pInput.permanent_address_line_1 || '').trim();

    if (!presentAddr || !permanentAddr) {
      throw new BadRequestException(
        'Please enter both your present address and permanent address.',
      );
    }

    const bankAccountName = String(bInput.bank_account_name || name).trim();
    const bankName = String(bInput.bank_name || '').trim();
    const bankAccount = String(bInput.bank_account || '').trim();
    const bankIfsc = String(bInput.bank_ifsc || '').trim().toUpperCase();
    const uan = String(bInput.uan || '').trim();
    const pfNomineeName = String(bInput.pf_nominee_name || '').trim();

    if (!isIntern) {
      if (!bankAccountName || !bankName || !bankAccount || !bankIfsc) {
        throw new BadRequestException(
          'Bank details (Account Holder, Bank Name, Account Number, and IFSC Code) are compulsory for permanent employees.',
        );
      }
      if (!uan || !pfNomineeName) {
        throw new BadRequestException(
          'PF UAN number and PF Nominee name are compulsory for permanent employees.',
        );
      }
    }

    const pendingUploads: Array<{
      id: string;
      doc_type: string;
      file_name: string;
      mime_type: string;
      size_bytes: number;
      bytes: Buffer;
      is_profile_photo: boolean;
    }> = [];
    const uploadedDocTypes = new Set<string>();
    const uploadTimestamp = new Date().toISOString();

    let profilePhotoBuffer: Buffer | null = null;
    for (const file of files || []) {
      const docType = OnboardingService.INVITE_FILE_FIELD_TO_DOC_TYPE[file.fieldname];
      if (!docType) {
        throw new BadRequestException(`Unsupported document upload field: ${file.fieldname}`);
      }
      if (!file.buffer?.length) continue;
      const allowedMimes: ReadonlySet<string> =
        file.fieldname === 'profile_photo'
          ? new Set(['image/png', 'image/jpeg', 'image/webp'])
          : ALLOWED_DOC_MIMES;
      const verifiedMime = detectVerifiedMime(file.buffer, allowedMimes);
      if (!verifiedMime) {
        throw new BadRequestException(
          file.fieldname === 'profile_photo'
            ? `${docType}: Invalid file signature. Only authentic PNG, JPG, or WEBP images are accepted.`
            : `${docType}: Invalid file signature. Only authentic PDF, PNG, JPG, or WEBP files are accepted.`,
        );
      }
      if (file.size > 2 * 1024 * 1024) {
        throw new BadRequestException(`${docType}: File size must be 2 MB or smaller.`);
      }
      if (file.fieldname === 'profile_photo') {
        profilePhotoBuffer = file.buffer;
      }
      const safeFileName = sanitizeDownloadFilename(file.originalname, `${docType}.bin`);
      pendingUploads.push({
        id: crypto.randomUUID(),
        doc_type: docType,
        file_name: safeFileName,
        mime_type: verifiedMime,
        size_bytes: file.size,
        bytes: file.buffer,
        is_profile_photo: file.fieldname === 'profile_photo',
      });
      uploadedDocTypes.add(docType.toLowerCase());
    }

    const requiredDocs = this.docsForEmploymentType(employmentType);
    const missingDocs = requiredDocs.filter(
      (docName) => !uploadedDocTypes.has(docName.toLowerCase()),
    );
    if (missingDocs.length > 0) {
      throw new BadRequestException(
        `Please upload all required photos/documents in the form: ${missingDocs.join(', ')}.`,
      );
    }

    const [dupEmp, dupUser] = await Promise.all([
      this.prisma.employee.findFirst({
        where: { companyId: invite.companyId, email: workEmail },
        select: { id: true },
      }),
      this.prisma.user.findFirst({
        where: { companyId: invite.companyId, email: workEmail },
        select: { id: true },
      }),
    ]);
    if (dupEmp || dupUser) {
      throw new ConflictException(
        'An HRMS account with this work email already exists. Please sign in directly.',
      );
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const formConfig = {
      ...this.normalizeFormConfig(invite.formConfig, employmentType),
      requiredDocuments: this.docsForEmploymentType(employmentType),
    };
    const now = new Date();

    let departmentId: string | null = null;
    if (department) {
      const dept = await this.prisma.department.findFirst({
        where: { companyId: invite.companyId, name: department },
        select: { id: true },
      });
      departmentId = dept?.id ?? null;
    }

    const personalInfoPayload = {
      preferred_name: String(pInput.preferred_name || name).trim(),
      date_of_birth: String(pInput.date_of_birth || '').trim(),
      gender: String(pInput.gender || '').trim(),
      nationality: String(pInput.nationality || 'Indian').trim(),
      marital_status: String(pInput.marital_status || '').trim(),
      blood_group: String(pInput.blood_group || '').trim(),
      personal_email: personalEmail,
      work_email: workEmail,
      phone,
      present_address_line_1: presentAddr,
      present_city: String(pInput.present_city || '').trim(),
      present_state: String(pInput.present_state || '').trim(),
      present_postal_code: String(pInput.present_postal_code || '').trim(),
      present_country: String(pInput.present_country || 'India').trim(),
      same_as_present: sameAsPresent,
      permanent_address_line_1: permanentAddr,
      permanent_city: sameAsPresent
        ? String(pInput.present_city || '').trim()
        : String(pInput.permanent_city || '').trim(),
      permanent_state: sameAsPresent
        ? String(pInput.present_state || '').trim()
        : String(pInput.permanent_state || '').trim(),
      permanent_postal_code: sameAsPresent
        ? String(pInput.present_postal_code || '').trim()
        : String(pInput.permanent_postal_code || '').trim(),
      permanent_country: sameAsPresent
        ? String(pInput.present_country || 'India').trim()
        : String(pInput.permanent_country || 'India').trim(),
      address_line_1: presentAddr,
      address_line_2: '',
      city: String(pInput.present_city || '').trim(),
      state: String(pInput.present_state || '').trim(),
      postal_code: String(pInput.present_postal_code || '').trim(),
      country: String(pInput.present_country || 'India').trim(),
      emergency_contact_name: String(pInput.emergency_contact_name || '').trim(),
      emergency_contact_relationship: String(pInput.emergency_contact_relationship || '').trim(),
      emergency_contact_phone: String(pInput.emergency_contact_phone || '').trim(),
    };

    const bankStatutoryPayload = {
      aadhaar_number: aadhaarNumber,
      pan_number: panNumber,
      bank_account_name: bankAccountName,
      bank_name: bankName,
      bank_account: bankAccount,
      bank_ifsc: bankIfsc,
      uan,
      pf_nominee_name: pfNomineeName,
    };

    const dobDate = this.parseCalendarDateOnly(
      personalInfoPayload.date_of_birth,
      'date of birth',
    );

    const created = await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.onboardingInvite.updateMany({
        where: {
          id: invite.id,
          tokenHash: invite.tokenHash,
          usedAt: null,
          expiresAt: { gt: now },
        },
        data: { usedAt: now },
      });
      if (claimed.count === 0) {
        throw new ConflictException(
          'This onboarding link is invalid, expired, or has already been claimed.',
        );
      }

      let sanitizedPhotoBytes: Buffer | null = null;
      if (profilePhotoBuffer) {
        sanitizedPhotoBytes = await this.sanitizeProfilePhotoBuffer(profilePhotoBuffer);
      }

      const employeeCode = await this.nextSequentialEmployeeCode(invite.companyId, tx);

      const writtenKeys: string[] = [];
      try {
        let avatarStorageKey: string | null = null;
        if (sanitizedPhotoBytes) {
          const savedAvatar = await this.storage.saveAvatar(
            invite.companyId,
            sanitizedPhotoBytes,
            'image/jpeg',
          );
          avatarStorageKey = savedAvatar.storageKey;
          writtenKeys.push(savedAvatar.storageKey);
        }

        const emp = await tx.employee.create({
          data: {
            companyId: invite.companyId,
            departmentId,
            employeeCode,
            name,
            email: workEmail,
            phone: phone || null,
            department: department || null,
            designation: designation || null,
            employmentType,
            basicSalary: 0,
            status: 'active',
            role: 'employee',
            passwordHash,
            joiningDate: joiningDateObj,
            ...(dobDate ? { dateOfBirth: dobDate } : {}),
            ...(avatarStorageKey ? { profileImage: avatarStorageKey } : {}),
            personalProfile: {
              preferred_name: personalInfoPayload.preferred_name,
              gender: personalInfoPayload.gender,
              nationality: personalInfoPayload.nationality,
              marital_status: personalInfoPayload.marital_status,
              blood_group: personalInfoPayload.blood_group,
              personal_email: personalEmail,
              work_email: workEmail,
              aadhaar_number: aadhaarNumber,
              present_address_line_1: personalInfoPayload.present_address_line_1,
              present_city: personalInfoPayload.present_city,
              present_state: personalInfoPayload.present_state,
              present_postal_code: personalInfoPayload.present_postal_code,
              present_country: personalInfoPayload.present_country,
              same_as_present: sameAsPresent,
              permanent_address_line_1: personalInfoPayload.permanent_address_line_1,
              permanent_city: personalInfoPayload.permanent_city,
              permanent_state: personalInfoPayload.permanent_state,
              permanent_postal_code: personalInfoPayload.permanent_postal_code,
              permanent_country: personalInfoPayload.permanent_country,
              address_line_1: personalInfoPayload.address_line_1,
              city: personalInfoPayload.city,
              state: personalInfoPayload.state,
              postal_code: personalInfoPayload.postal_code,
              country: personalInfoPayload.country,
            },
            emergencyContact: {
              name: personalInfoPayload.emergency_contact_name,
              relationship: personalInfoPayload.emergency_contact_relationship,
              phone: personalInfoPayload.emergency_contact_phone,
            },
            employmentDetails: {
              work_mode: 'office',
            },
            compensationDetails: {
              aadhaar_number: aadhaarNumber,
              pan_number: panNumber,
              bank_account_name: bankAccountName,
              bank_name: bankName,
              bank_account: bankAccount,
              bank_ifsc: bankIfsc,
              uan,
              pf_nominee_name: pfNomineeName,
            },
          },
        });

        const uploadedItems: Array<{
          id: string;
          doc_type: string;
          file_name: string;
          mime_type: string;
          size_bytes: number;
          storage_key: string;
          sha256: string;
          uploaded_at: string;
        }> = [];
        for (const item of pendingUploads) {
          const itemBytes =
            item.is_profile_photo && sanitizedPhotoBytes ? sanitizedPhotoBytes : item.bytes;
          const itemMime =
            item.is_profile_photo && sanitizedPhotoBytes ? 'image/jpeg' : item.mime_type;
          const savedDoc = await this.storage.saveOnboardingDocument(
            invite.companyId,
            emp.id,
            item.id,
            itemMime,
            itemBytes,
          );
          writtenKeys.push(savedDoc.storageKey);
          uploadedItems.push({
            id: item.id,
            doc_type: item.doc_type,
            file_name: item.file_name,
            mime_type: itemMime,
            size_bytes: savedDoc.sizeBytes,
            storage_key: savedDoc.storageKey,
            sha256: savedDoc.sha256,
            uploaded_at: uploadTimestamp,
          });
        }

        const prefill = this.prefillFromEmployee(emp);
        const onboarding = await tx.employeeOnboarding.create({
          data: {
            companyId: invite.companyId,
            employeeId: emp.id,
            status: 'submitted',
            formConfig: formConfig as any,
            jobAssignment: { ...prefill.job_assignment, employment_type: employmentType } as any,
            personalInfo: personalInfoPayload as any,
            bankStatutory: bankStatutoryPayload as any,
            familyNomination: {
              members: Array.isArray(fInput.members) ? fInput.members : [],
            } as any,
            documents: {
              items: uploadedItems,
              policy_acknowledged: Boolean(body.policy_acknowledged ?? true),
              declaration_accepted: Boolean(body.declaration_accepted ?? true),
            } as any,
            sectionReviews: this.defaultSectionReviews() as any,
            initiatedAt: invite.createdAt,
            initiatedBy: invite.createdBy || 'HR Admin',
            passwordSetAt: now,
            submittedAt: now,
          },
        });

        await tx.onboardingInvite.update({
          where: { id: invite.id },
          data: {
            usedAt: now,
            employeeId: emp.id,
            recipientEmail: invite.recipientEmail || workEmail,
          },
        });

        return { emp, onboarding };
      } catch (err) {
        await this.storage.deleteMany(writtenKeys);
        throw err;
      }
    });

    await this.notifications
      .notifyHr(
        invite.companyId,
        'New Employee Onboarding Submitted',
        `${created.emp.name} (${created.emp.employeeCode}) created their Worexa HRMS account and submitted their complete onboarding packet for review.`,
        'info',
        {
          eventType: 'onboarding.invite_claimed',
          sourceEmployeeId: created.emp.id,
          sourceRequestId: created.onboarding.id,
        },
      )
      .catch(() => undefined);

    await this.audit.log({
      companyId: invite.companyId,
      actorId: created.emp.id,
      actorRole: 'employee',
      action: 'onboarding.claim_invite',
      entityType: 'employee_onboarding',
      entityId: created.onboarding.id,
      details: {
        invite_id: invite.id,
        employee_code: created.emp.employeeCode,
        email: created.emp.email,
        employment_type: employmentType,
        uploaded_docs: pendingUploads.map((i) => i.doc_type),
      },
    });

    return {
      employee_code: created.emp.employeeCode,
      email: created.emp.email,
      personal_email: personalEmail,
      name: created.emp.name,
      employment_type: employmentType,
      company_slug: invite.company.slug,
    };
  }

  async validateSetupToken(rawToken: string) {
    const token = String(rawToken || '').trim();
    if (!token) throw new BadRequestException('Onboarding setup token is required.');

    const rec = await this.prisma.employeeOnboarding.findFirst({
      where: {
        setupTokenHash: this.hashToken(token),
        setupTokenExpiresAt: { gt: new Date() },
      },
      include: {
        employee: {
          select: {
            id: true,
            name: true,
            email: true,
            employeeCode: true,
            designation: true,
            department: true,
            joiningDate: true,
          },
        },
        company: { select: { id: true, name: true, slug: true } },
      },
    });

    if (!rec) {
      throw new BadRequestException(
        'This onboarding link is invalid or has expired. Ask HR to resend your welcome email.',
      );
    }

    return {
      employee_name: rec.employee.name,
      email: rec.employee.email,
      employee_code: rec.employee.employeeCode,
      designation: rec.employee.designation || '',
      department: rec.employee.department || '',
      joining_date: formatDateIst(rec.employee.joiningDate),
      company_name: rec.company.name,
      company_slug: rec.company.slug,
    };
  }

  async completePasswordSetup(rawToken: string, password: string) {
    const token = String(rawToken || '').trim();
    const pwd = String(password || '').trim();
    if (!token) throw new BadRequestException('Setup token is required.');
    if (pwd.length < 8) {
      throw new BadRequestException('Password must be at least 8 non-space characters long.');
    }

    const tokenHash = this.hashToken(token);
    const now = new Date();
    const rec = await this.prisma.employeeOnboarding.findFirst({
      where: {
        setupTokenHash: tokenHash,
        setupTokenExpiresAt: { gt: now },
      },
      include: { employee: true, company: true },
    });

    if (!rec) {
      throw new BadRequestException(
        'This onboarding link is invalid or has expired. Ask HR to resend your welcome email.',
      );
    }

    const passwordHash = await bcrypt.hash(pwd, 12);

    await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.employeeOnboarding.updateMany({
        where: {
          id: rec.id,
          setupTokenHash: tokenHash,
          setupTokenExpiresAt: { gt: now },
        },
        data: {
          setupTokenHash: null,
          setupTokenExpiresAt: null,
          passwordSetAt: now,
          status: ['invited', 'draft'].includes(rec.status) ? 'ess_in_progress' : rec.status,
        },
      });
      if (claimed.count === 0) {
        throw new ConflictException(
          'This onboarding link has already been used or expired. Ask HR to resend your welcome email.',
        );
      }

      await tx.employee.update({
        where: { id: rec.employeeId },
        data: { passwordHash },
      });

      await tx.refreshToken.updateMany({
        where: {
          companyId: rec.companyId,
          subjectId: rec.employeeId,
          revokedAt: null,
        },
        data: { revokedAt: now },
      });
    });

    await this.redis
      ?.revokeUserTokensIssuedBefore(rec.companyId, rec.employeeId, 86400)
      .catch(() => undefined);

    return {
      email: rec.employee.email,
      name: rec.employee.name,
      company_slug: rec.company.slug,
    };
  }

  async getEssOnboarding(user: AuthenticatedUser) {
    const emp = await this.prisma.employee.findFirst({
      where: { id: user.id, companyId: user.companyId },
    });
    if (!emp) {
      throw new NotFoundException('Employee profile not found for this account.');
    }

    const rec = await this.prisma.employeeOnboarding.findUnique({
      where: { employeeId: emp.id },
    });

    return {
      initiated: Boolean(rec),
      onboarding: this.normalizeOnboarding(emp, rec),
    };
  }

  private async getOrCreateEssRecord(user: AuthenticatedUser) {
    const emp = await this.prisma.employee.findFirst({
      where: { id: user.id, companyId: user.companyId },
    });
    if (!emp) throw new NotFoundException('Employee profile not found.');

    const rec = await this.prisma.employeeOnboarding.findUnique({
      where: { employeeId: emp.id },
    });
    if (!rec) {
      throw new BadRequestException('HR has not initiated your onboarding form yet.');
    }
    if (rec.status === 'submitted') {
      throw new BadRequestException('Your onboarding packet has already been submitted and is locked for HR review.');
    }
    if (rec.status === 'verified_closed') {
      throw new BadRequestException('Your onboarding has already been verified and closed.');
    }
    return { emp, rec };
  }

  async saveEssDraft(user: AuthenticatedUser, body: Record<string, any>) {
    const { emp, rec: initialRec } = await this.getOrCreateEssRecord(user);

    const updated = await this.prisma.$transaction(async (tx) => {
      if (typeof tx.$executeRaw === 'function') {
        await tx.$executeRaw`SELECT id FROM employee_onboardings WHERE id = ${initialRec.id}::uuid FOR UPDATE`;
      }
      const rec = await tx.employeeOnboarding.findUnique({ where: { id: initialRec.id } });
      if (!rec || rec.status === 'submitted' || rec.status === 'verified_closed') {
        throw new ConflictException('Your onboarding packet is locked and cannot be modified.');
      }

      const existingDocs = (rec.documents as any) || { items: [] };
      const authoritativeEmpType =
        (rec.jobAssignment as any)?.employment_type || emp.employmentType || 'full_time';
      const nextJobAssignment = (rec.jobAssignment as any) || {};
      const nextFormConfig = this.normalizeFormConfig(rec.formConfig, authoritativeEmpType);

      const safePersonalInfo =
        body.personal_info !== undefined
          ? sanitizeStructuredPayload(body.personal_info, {
              maxDepth: 4,
              maxKeys: 60,
              maxArrayLength: 20,
              maxStringLength: 1000,
            })
          : (rec.personalInfo as any);
      if (safePersonalInfo?.date_of_birth) {
        this.parseCalendarDateOnly(safePersonalInfo.date_of_birth, 'date of birth');
      }
      const safeBankStatutory =
        body.bank_statutory !== undefined
          ? sanitizeStructuredPayload(body.bank_statutory, {
              maxDepth: 3,
              maxKeys: 30,
              maxArrayLength: 10,
              maxStringLength: 200,
            })
          : (rec.bankStatutory as any);
      const safeFamilyNomination =
        body.family_nomination !== undefined
          ? sanitizeStructuredPayload(body.family_nomination, {
              maxDepth: 4,
              maxKeys: 40,
              maxArrayLength: 25,
              maxStringLength: 300,
            })
          : (rec.familyNomination as any);

      const claimed = await tx.employeeOnboarding.updateMany({
        where: {
          id: rec.id,
          companyId: user.companyId,
          status: { notIn: ['submitted', 'verified_closed'] },
        },
        data: {
          formConfig: nextFormConfig as any,
          jobAssignment: nextJobAssignment as any,
          personalInfo: safePersonalInfo,
          bankStatutory: safeBankStatutory,
          familyNomination: safeFamilyNomination,
          documents: {
            items: Array.isArray(existingDocs.items) ? existingDocs.items : [],
            policy_acknowledged:
              body.documents?.policy_acknowledged !== undefined
                ? Boolean(body.documents.policy_acknowledged)
                : Boolean(existingDocs.policy_acknowledged),
            declaration_accepted:
              body.documents?.declaration_accepted !== undefined
                ? Boolean(body.documents.declaration_accepted)
                : Boolean(existingDocs.declaration_accepted),
          } as any,
          status: ['draft', 'invited'].includes(rec.status) ? 'ess_in_progress' : rec.status,
        },
      });
      if (claimed.count === 0) {
        throw new ConflictException('Your onboarding packet is locked and cannot be modified.');
      }
      return tx.employeeOnboarding.findUnique({ where: { id: rec.id } });
    });

    return this.normalizeOnboarding(emp, updated);
  }

  async uploadEssDocument(
    user: AuthenticatedUser,
    docType: string,
    file?: Express.Multer.File,
  ) {
    const { emp, rec: initialRec } = await this.getOrCreateEssRecord(user);
    if (!file || !file.buffer?.length) {
      throw new BadRequestException('Please choose a document file to upload.');
    }
    const verifiedMime = detectVerifiedMime(file.buffer, ALLOWED_DOC_MIMES);
    if (!verifiedMime) {
      throw new BadRequestException(
        'Invalid file signature. Only authentic PDF, PNG, JPG, or WEBP files are accepted.',
      );
    }
    if (file.size > 2 * 1024 * 1024) {
      throw new BadRequestException('Document size must be 2 MB or smaller.');
    }

    const safeFileName = sanitizeDownloadFilename(file.originalname, 'document');
    const docId = crypto.randomUUID();

    let replacedStorageKeys: string[] = [];
    const updated = await this.prisma.$transaction(async (tx) => {
      if (typeof tx.$executeRaw === 'function') {
        await tx.$executeRaw`SELECT id FROM employee_onboardings WHERE id = ${initialRec.id}::uuid FOR UPDATE`;
      }
      const rec = await tx.employeeOnboarding.findUnique({ where: { id: initialRec.id } });
      if (!rec || rec.status === 'submitted' || rec.status === 'verified_closed') {
        throw new ConflictException('Your onboarding packet is locked and cannot be modified.');
      }

      const normalizedCfg = this.normalizeFormConfig(
        rec.formConfig,
        (rec.jobAssignment as any)?.employment_type || emp.employmentType || 'full_time',
      );
      const allowedDocTypes = new Map<string, string>();
      for (const label of [
        ...INTERN_REQUIRED_DOCS,
        ...INTERN_OPTIONAL_DOCS,
        ...PERMANENT_REQUIRED_DOCS,
        ...(normalizedCfg.requiredDocuments || []),
        'Supporting Document',
      ]) {
        const clean = String(label || '').replace(/[^\w\s\-&/().]/g, '').trim().slice(0, 80);
        if (clean) allowedDocTypes.set(clean.toLowerCase(), clean);
      }

      const rawDocType =
        String(docType || '').replace(/[^\w\s\-&/().]/g, '').trim().slice(0, 80) ||
        'Supporting Document';
      const cleanDocType = allowedDocTypes.get(rawDocType.toLowerCase());
      if (!cleanDocType) {
        throw new BadRequestException('Unsupported document type for this onboarding form.');
      }

      let finalMime = verifiedMime;
      let finalBuffer = file.buffer;
      if (cleanDocType === 'Profile Photo') {
        if (!['image/png', 'image/jpeg', 'image/webp'].includes(verifiedMime)) {
          throw new BadRequestException(
            'Profile Photo must be an authentic PNG, JPG, or WEBP image.',
          );
        }
        finalBuffer = await this.sanitizeProfilePhotoBuffer(file.buffer);
        finalMime = 'image/jpeg';
      }

      const existingDocs = (rec.documents as any) || { items: [] };
      const existingItems = Array.isArray(existingDocs.items) ? existingDocs.items : [];
      replacedStorageKeys = existingItems
        .filter((item: any) => String(item.doc_type).toLowerCase() === cleanDocType.toLowerCase())
        .map((item: any) => item.storage_key)
        .filter((k: unknown): k is string => typeof k === 'string');

      const filtered = existingItems.filter(
        (item: any) => String(item.doc_type).toLowerCase() !== cleanDocType.toLowerCase(),
      );
      if (filtered.length >= Math.max(10, allowedDocTypes.size)) {
        throw new BadRequestException('Maximum onboarding document count reached.');
      }

      const saved = await this.storage.saveOnboardingDocument(
        user.companyId,
        emp.id,
        docId,
        finalMime,
        finalBuffer,
      );
      try {
        filtered.push({
          id: docId,
          doc_type: cleanDocType,
          file_name: safeFileName,
          mime_type: finalMime,
          size_bytes: saved.sizeBytes,
          storage_key: saved.storageKey,
          sha256: saved.sha256,
          uploaded_at: new Date().toISOString(),
        });

        const claimed = await tx.employeeOnboarding.updateMany({
          where: {
            id: rec.id,
            companyId: user.companyId,
            status: { notIn: ['submitted', 'verified_closed'] },
          },
          data: {
            documents: {
              items: filtered,
              policy_acknowledged: Boolean(existingDocs.policy_acknowledged),
              declaration_accepted: Boolean(existingDocs.declaration_accepted),
            } as any,
            status: ['draft', 'invited'].includes(rec.status) ? 'ess_in_progress' : rec.status,
          },
        });
        if (claimed.count === 0) {
          throw new ConflictException('Your onboarding packet is locked and cannot be modified.');
        }
        return tx.employeeOnboarding.findUnique({ where: { id: rec.id } });
      } catch (err) {
        await this.storage.delete(saved.storageKey);
        throw err;
      }
    });

    await this.storage.deleteMany(replacedStorageKeys);
    return this.normalizeOnboarding(emp, updated);
  }

  async removeEssDocument(user: AuthenticatedUser, docId: string) {
    const { emp, rec: initialRec } = await this.getOrCreateEssRecord(user);
    let removedKeys: string[] = [];
    const updated = await this.prisma.$transaction(async (tx) => {
      if (typeof tx.$executeRaw === 'function') {
        await tx.$executeRaw`SELECT id FROM employee_onboardings WHERE id = ${initialRec.id}::uuid FOR UPDATE`;
      }
      const rec = await tx.employeeOnboarding.findUnique({ where: { id: initialRec.id } });
      if (!rec || rec.status === 'submitted' || rec.status === 'verified_closed') {
        throw new ConflictException('Your onboarding packet is locked and cannot be modified.');
      }
      const existingDocs = (rec.documents as any) || { items: [] };
      const items = Array.isArray(existingDocs.items) ? existingDocs.items : [];
      removedKeys = items
        .filter((item: any) => item.id === docId)
        .map((item: any) => item.storage_key)
        .filter((k: unknown): k is string => typeof k === 'string');

      const claimed = await tx.employeeOnboarding.updateMany({
        where: {
          id: rec.id,
          companyId: user.companyId,
          status: { notIn: ['submitted', 'verified_closed'] },
        },
        data: {
          documents: {
            ...existingDocs,
            items: items.filter((item: any) => item.id !== docId),
          } as any,
        },
      });
      if (claimed.count === 0) {
        throw new ConflictException('Your onboarding packet is locked and cannot be modified.');
      }
      return tx.employeeOnboarding.findUnique({ where: { id: rec.id } });
    });

    await this.storage.deleteMany(removedKeys);
    return this.normalizeOnboarding(emp, updated);
  }

  async submitEssOnboarding(user: AuthenticatedUser, body: Record<string, any>) {
    const { emp, rec: initialRec } = await this.getOrCreateEssRecord(user);
    const { updated, wasRejected } = await this.prisma.$transaction(async (tx) => {
      if (typeof tx.$executeRaw === 'function') {
        await tx.$executeRaw`SELECT id FROM employee_onboardings WHERE id = ${initialRec.id}::uuid FOR UPDATE`;
      }
      const rec = await tx.employeeOnboarding.findUnique({ where: { id: initialRec.id } });
      if (!rec || rec.status === 'submitted' || rec.status === 'verified_closed') {
        throw new ConflictException('Your onboarding packet has already been submitted and is locked.');
      }

      // Authoritative employment type is governed by HR / invite record, never self-downgraded by ESS body.
      const empType =
        (rec.jobAssignment as any)?.employment_type || emp.employmentType || 'full_time';
      const isIntern = empType === 'intern';

      const cfg = this.normalizeFormConfig(rec.formConfig, empType);
      const existingDocs = (rec.documents as any) || { items: [] };

      const personalInfo = sanitizeStructuredPayload(
        body.personal_info ?? (rec.personalInfo as any) ?? {},
        { maxDepth: 4, maxKeys: 60, maxArrayLength: 20, maxStringLength: 1000 },
      );
      if (personalInfo?.date_of_birth) {
        this.parseCalendarDateOnly(personalInfo.date_of_birth, 'date of birth');
      }
      const bankStatutory = sanitizeStructuredPayload(
        body.bank_statutory ?? (rec.bankStatutory as any) ?? {},
        { maxDepth: 3, maxKeys: 30, maxArrayLength: 10, maxStringLength: 200 },
      );
      const familyNomination = sanitizeStructuredPayload(
        body.family_nomination ?? (rec.familyNomination as any) ?? { members: [] },
        { maxDepth: 4, maxKeys: 40, maxArrayLength: 25, maxStringLength: 300 },
      );
      const mergedDocs = {
        items: Array.isArray(existingDocs.items) ? existingDocs.items : [],
        policy_acknowledged: Boolean(body.documents?.policy_acknowledged ?? existingDocs.policy_acknowledged),
        declaration_accepted: Boolean(body.documents?.declaration_accepted ?? existingDocs.declaration_accepted),
      };

      const presentAddr = personalInfo.present_address_line_1 || personalInfo.address_line_1;
      const permanentAddr = personalInfo.same_as_present
        ? presentAddr
        : personalInfo.permanent_address_line_1 || presentAddr;

      if (cfg.sections.personal_employment) {
        if (
          !personalInfo.phone ||
          !personalInfo.personal_email ||
          !(personalInfo.work_email || emp.email) ||
          !presentAddr ||
          !permanentAddr
        ) {
          throw new BadRequestException(
            'Please complete mobile number, personal email, work email, present address, and permanent address.',
          );
        }
      }

      if (cfg.sections.bank_statutory) {
        if (!bankStatutory.aadhaar_number || !bankStatutory.pan_number) {
          throw new BadRequestException(
            'Please enter both your Aadhaar number and PAN number.',
          );
        }
        if (!isIntern) {
          if (!bankStatutory.bank_name || !bankStatutory.bank_account || !bankStatutory.bank_ifsc) {
            throw new BadRequestException(
              'Bank details (Bank Name, Account Number, and IFSC Code) are compulsory for permanent employees.',
            );
          }
          if (!bankStatutory.uan || !bankStatutory.pf_nominee_name) {
            throw new BadRequestException(
              'PF UAN number and PF Nominee name are required for permanent employees.',
            );
          }
        }
      }

      if (cfg.sections.documents) {
        const requiredList = this.docsForEmploymentType(empType);
        const uploadedTypes = new Set(
          mergedDocs.items.map((i: any) => String(i.doc_type || '').toLowerCase()),
        );
        const missingDocs = requiredList.filter(
          (docName) => !uploadedTypes.has(docName.toLowerCase()),
        );
        if (missingDocs.length > 0) {
          throw new BadRequestException(
            `Please upload all required documents: ${missingDocs.join(', ')}.`,
          );
        }
        if (!mergedDocs.policy_acknowledged || !mergedDocs.declaration_accepted) {
          throw new BadRequestException(
            'Please accept both the company policy acknowledgement and onboarding declaration.',
          );
        }
      }

      const wasReqChanges = rec.status === 'changes_requested';
      const currentReviews = this.defaultSectionReviews(rec.sectionReviews);
      for (const key of ONBOARDING_SECTION_KEYS) {
        if (currentReviews[key].status === 'rejected') {
          currentReviews[key] = { status: 'pending', remarks: currentReviews[key].remarks };
        }
      }

      const now = new Date();
      const claimed = await tx.employeeOnboarding.updateMany({
        where: {
          id: rec.id,
          companyId: user.companyId,
          status: { notIn: ['submitted', 'verified_closed'] },
        },
        data: {
          personalInfo: personalInfo as any,
          bankStatutory: bankStatutory as any,
          familyNomination: familyNomination as any,
          documents: mergedDocs as any,
          sectionReviews: currentReviews as any,
          status: 'submitted',
          submittedAt: rec.submittedAt || now,
          resubmittedAt: wasReqChanges ? now : rec.resubmittedAt,
        },
      });
      if (claimed.count === 0) {
        throw new ConflictException('Your onboarding packet has already been submitted and is locked.');
      }
      const nextRec = await tx.employeeOnboarding.findUnique({ where: { id: rec.id } });
      return { updated: nextRec, wasRejected: wasReqChanges };
    });

    await this.notifications
      .notifyHr(
        user.companyId,
        wasRejected ? 'Onboarding Resubmitted' : 'Onboarding Submitted for Review',
        `${emp.name} (${emp.employeeCode}) ${wasRejected ? 'corrected and resubmitted' : 'submitted'} their onboarding packet for HR review.`,
        'info',
        {
          eventType: 'onboarding.submitted',
          sourceEmployeeId: emp.id,
          sourceRequestId: initialRec.id,
        },
      )
      .catch(() => undefined);

    await this.audit.log({
      companyId: user.companyId,
      actorId: user.id,
      actorRole: user.role,
      action: wasRejected ? 'onboarding.resubmit' : 'onboarding.submit',
      entityType: 'employee_onboarding',
      entityId: initialRec.id,
    });

    return this.normalizeOnboarding(emp, updated);
  }

  async rejectOnboarding(user: AuthenticatedUser, id: string, body: Record<string, any>) {
    const rec = await this.prisma.employeeOnboarding.findFirst({
      where: { id, companyId: user.companyId },
      include: { employee: true, company: true },
    });
    if (!rec) throw new NotFoundException('Onboarding record not found.');
    if (rec.status === 'verified_closed') {
      throw new ConflictException('Onboarding packet has already been verified and closed.');
    }

    const incoming = body.section_reviews && typeof body.section_reviews === 'object' ? body.section_reviews : {};
    const reviews = this.defaultSectionReviews(rec.sectionReviews);
    let rejectedCount = 0;

    for (const key of ONBOARDING_SECTION_KEYS) {
      if (incoming[key]) {
        const st = incoming[key].status === 'rejected' ? 'rejected' : incoming[key].status === 'approved' ? 'approved' : 'pending';
        reviews[key] = {
          status: st,
          remarks: String(incoming[key].remarks || '').trim(),
        };
      }
      if (reviews[key].status === 'rejected') rejectedCount++;
    }

    const overallRemarks = String(body.review_remarks || '').trim();
    if (rejectedCount === 0 && !overallRemarks) {
      throw new BadRequestException('Mark at least one section as rejected or provide review remarks.');
    }
    if (rejectedCount === 0 && overallRemarks) {
      reviews.personal_employment = { status: 'rejected', remarks: overallRemarks };
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.employeeOnboarding.updateMany({
        where: { id: rec.id, companyId: user.companyId, status: { not: 'verified_closed' } },
        data: {
          sectionReviews: reviews as any,
          reviewRemarks: overallRemarks || null,
          status: 'changes_requested',
          reviewedAt: new Date(),
          reviewedBy: user.name,
        },
      });
      if (claimed.count === 0) {
        throw new ConflictException('Onboarding packet has already been verified and closed.');
      }
      return tx.employeeOnboarding.findUniqueOrThrow({ where: { id: rec.id } });
    });

    const summaryLines = ONBOARDING_SECTION_KEYS
      .filter((k) => reviews[k].status === 'rejected')
      .map((k) => `- ${k.replace(/_/g, ' ')}: ${reviews[k].remarks || 'Correction required'}`);

    await this.notifications
      .notifyEmployee(
        user.companyId,
        rec.employeeId,
        'Onboarding Corrections Requested',
        `HR reviewed your onboarding and requested corrections. Open My Onboarding to update and resubmit.`,
        'warning',
        { eventType: 'onboarding.changes_requested', sourceRequestId: rec.id },
      )
      .catch(() => undefined);

    await this.mailService.sendOnboardingActionEmail({
      to: rec.employee.email,
      name: rec.employee.name,
      companyName: rec.company.name,
      subject: 'Action Required: Update & resubmit your onboarding details',
      heading: 'Onboarding Review Remarks',
      bodyText: `HR reviewed your onboarding submission and requested updates in the following section(s):\n\n${summaryLines.join('\n')}${overallRemarks ? `\n\nHR Remarks: ${overallRemarks}` : ''}\n\nPlease log in to your ESS Onboarding Portal to correct and resubmit.`,
      ctaUrl: `${this.webOrigin()}/ess-onboarding`,
      ctaLabel: 'Open ESS Onboarding Portal',
    });

    await this.audit.log({
      companyId: user.companyId,
      actorId: user.id,
      actorRole: user.role,
      action: 'onboarding.reject',
      entityType: 'employee_onboarding',
      entityId: rec.id,
      details: { section_reviews: reviews, review_remarks: overallRemarks },
    });

    return this.normalizeOnboarding(rec.employee, updated);
  }

  async approveAndVerifyOnboarding(user: AuthenticatedUser, id: string, body: Record<string, any>) {
    const rec = await this.prisma.employeeOnboarding.findFirst({
      where: { id, companyId: user.companyId },
      include: { employee: true, company: true },
    });
    if (!rec) throw new NotFoundException('Onboarding record not found.');
    if (rec.status === 'verified_closed') {
      throw new ConflictException('Onboarding packet has already been verified and closed.');
    }

    const emp = rec.employee;
    const p: any = rec.personalInfo || {};
    const b: any = rec.bankStatutory || {};
    const j: any = rec.jobAssignment || {};
    const fn: any = rec.familyNomination || { members: [] };

    const approvedReviews = this.defaultSectionReviews(undefined, 'approved');
    const now = new Date();

    const existingPersonal = typeof emp.personalProfile === 'object' && emp.personalProfile ? (emp.personalProfile as Record<string, any>) : {};
    const existingEmergency = typeof emp.emergencyContact === 'object' && emp.emergencyContact ? (emp.emergencyContact as Record<string, any>) : {};
    const existingEmployment = typeof emp.employmentDetails === 'object' && emp.employmentDetails ? (emp.employmentDetails as Record<string, any>) : {};
    const existingComp = typeof emp.compensationDetails === 'object' && emp.compensationDetails ? (emp.compensationDetails as Record<string, any>) : {};

    const docItems: any[] = Array.isArray((rec.documents as any)?.items) ? (rec.documents as any).items : [];
    const profilePhotoDoc = docItems.find(
      (d) =>
        String(d.doc_type || '').toLowerCase() === 'profile photo' &&
        (typeof d.storage_key === 'string' ||
          (typeof d.data_url === 'string' && d.data_url.startsWith('data:image/'))),
    );

    let syncedAvatarKey: string | null = null;
    if (profilePhotoDoc) {
      let rawPhotoBytes: Buffer | null = null;
      if (profilePhotoDoc.storage_key) {
        rawPhotoBytes = await this.storage.readBytes(profilePhotoDoc.storage_key);
      } else if (profilePhotoDoc.data_url) {
        rawPhotoBytes = parseDataUrl(profilePhotoDoc.data_url)?.bytes ?? null;
      }
      if (rawPhotoBytes) {
        const cleanAvatar = await this.sanitizeProfilePhotoBuffer(rawPhotoBytes);
        const savedAvatar = await this.storage.saveAvatar(
          user.companyId,
          cleanAvatar,
          'image/jpeg',
        );
        syncedAvatarKey = savedAvatar.storageKey;
      }
    }

    const presentAddr1 = p.present_address_line_1 || p.address_line_1 || existingPersonal.address_line_1 || '';
    const permAddr1 = p.same_as_present
      ? presentAddr1
      : p.permanent_address_line_1 || existingPersonal.permanent_address_line_1 || presentAddr1;

    const updatedEmpData: Record<string, any> = {
      phone: p.phone || emp.phone,
      department: j.department || emp.department,
      designation: j.designation || emp.designation,
      branch: j.branch || emp.branch,
      shift: j.shift || emp.shift,
      employmentType: j.employment_type || emp.employmentType,
      reportingManager: j.reporting_manager || emp.reportingManager,
      joiningDate: this.parseCalendarDateSafe(j.joining_date) ?? emp.joiningDate,
      dateOfBirth: this.parseCalendarDateSafe(p.date_of_birth) ?? emp.dateOfBirth,
      ...(syncedAvatarKey ? { profileImage: syncedAvatarKey } : {}),
      personalProfile: {
        ...existingPersonal,
        preferred_name: p.preferred_name || existingPersonal.preferred_name || '',
        gender: p.gender || existingPersonal.gender || '',
        nationality: p.nationality || existingPersonal.nationality || '',
        marital_status: p.marital_status || existingPersonal.marital_status || '',
        blood_group: p.blood_group || existingPersonal.blood_group || '',
        personal_email: p.personal_email || existingPersonal.personal_email || '',
        work_email: p.work_email || emp.email || '',
        aadhaar_number: b.aadhaar_number || existingPersonal.aadhaar_number || '',
        present_address_line_1: presentAddr1,
        present_city: p.present_city || p.city || existingPersonal.city || '',
        present_state: p.present_state || p.state || existingPersonal.state || '',
        present_postal_code: p.present_postal_code || p.postal_code || existingPersonal.postal_code || '',
        present_country: p.present_country || p.country || existingPersonal.country || 'India',
        permanent_address_line_1: permAddr1,
        permanent_city: (p.same_as_present ? p.present_city : p.permanent_city) || existingPersonal.permanent_city || '',
        permanent_state: (p.same_as_present ? p.present_state : p.permanent_state) || existingPersonal.permanent_state || '',
        permanent_postal_code: (p.same_as_present ? p.present_postal_code : p.permanent_postal_code) || existingPersonal.permanent_postal_code || '',
        permanent_country: (p.same_as_present ? p.present_country : p.permanent_country) || existingPersonal.permanent_country || 'India',
        address_line_1: presentAddr1,
        address_line_2: p.address_line_2 || existingPersonal.address_line_2 || '',
        city: p.present_city || p.city || existingPersonal.city || '',
        state: p.present_state || p.state || existingPersonal.state || '',
        postal_code: p.present_postal_code || p.postal_code || existingPersonal.postal_code || '',
        country: p.present_country || p.country || existingPersonal.country || 'India',
        family_members_count: Array.isArray(fn.members) ? fn.members.length : 0,
      },
      emergencyContact: {
        ...existingEmergency,
        name: p.emergency_contact_name || existingEmergency.name || '',
        relationship: p.emergency_contact_relationship || existingEmergency.relationship || '',
        phone: p.emergency_contact_phone || existingEmergency.phone || '',
      },
      employmentDetails: {
        ...existingEmployment,
        manager_name: j.reporting_manager || existingEmployment.manager_name || '',
        work_mode: j.work_mode || existingEmployment.work_mode || 'office',
        probation_end_date: j.probation_end_date || existingEmployment.probation_end_date || '',
        shift: j.shift || existingEmployment.shift || '',
        onb_offer_signed: true,
        onb_docs_verified: true,
        onb_bank_tax: true,
        onb_it_provisioning: true,
        onb_policy_orientation: true,
        onb_manager_probation: true,
      },
      compensationDetails: {
        ...existingComp,
        aadhaar_number: b.aadhaar_number || existingComp.aadhaar_number || '',
        bank_account_name: b.bank_account_name || existingComp.bank_account_name || '',
        bank_name: b.bank_name || existingComp.bank_name || '',
        bank_account: b.bank_account || existingComp.bank_account || '',
        bank_ifsc: b.bank_ifsc || existingComp.bank_ifsc || '',
        pan_number: b.pan_number || existingComp.pan_number || '',
        uan: b.uan || existingComp.uan || '',
        pf_nominee_name: b.pf_nominee_name || existingComp.pf_nominee_name || '',
      },
    };

    let updatedEmp: any;
    let updatedOnb: any;
    try {
      [updatedEmp, updatedOnb] = await this.prisma.$transaction(async (tx) => {
        const claimed = await tx.employeeOnboarding.updateMany({
          where: { id: rec.id, companyId: user.companyId, status: { not: 'verified_closed' } },
          data: {
            status: 'verified_closed',
            sectionReviews: approvedReviews as any,
            reviewRemarks: body.review_remarks ? String(body.review_remarks).trim() : rec.reviewRemarks,
            reviewedAt: now,
            reviewedBy: user.name,
            verifiedAt: now,
            verifiedBy: user.name,
          },
        });
        if (claimed.count === 0) {
          throw new ConflictException('Onboarding packet has already been verified and closed.');
        }
        const nextEmp = await tx.employee.update({
          where: { id: emp.id },
          data: updatedEmpData,
        });
        const nextOnb = await tx.employeeOnboarding.findUniqueOrThrow({ where: { id: rec.id } });
        return [nextEmp, nextOnb] as const;
      });
    } catch (err) {
      if (syncedAvatarKey) {
        await this.storage.delete(syncedAvatarKey);
      }
      throw err;
    }

    if (syncedAvatarKey && emp.profileImage && emp.profileImage !== syncedAvatarKey) {
      await this.storage.delete(emp.profileImage);
    }

    await this.notifications
      .notifyEmployee(
        user.companyId,
        emp.id,
        'Onboarding Verified & Closed',
        'All your onboarding information and documents have been approved and your employee profile is now updated.',
        'success',
        { eventType: 'onboarding.verified_closed', sourceRequestId: rec.id },
      )
      .catch(() => undefined);

    await this.mailService.sendOnboardingActionEmail({
      to: emp.email,
      name: emp.name,
      companyName: rec.company.name,
      subject: 'Your employee onboarding has been verified & closed',
      heading: 'Onboarding Complete',
      bodyText: `HR has approved all of your submitted onboarding information and documents, and updated your official employee record at ${rec.company.name}. Welcome aboard!`,
      ctaUrl: `${this.webOrigin()}/`,
      ctaLabel: 'Open Employee Portal',
    });

    await this.audit.log({
      companyId: user.companyId,
      actorId: user.id,
      actorRole: user.role,
      action: 'onboarding.approve_verify',
      entityType: 'employee_onboarding',
      entityId: rec.id,
      details: { employee_id: emp.id },
    });

    return this.normalizeOnboarding(updatedEmp, updatedOnb);
  }

  async downloadDocument(user: AuthenticatedUser, onboardingId: string, docId: string) {
    const rec = await this.prisma.employeeOnboarding.findFirst({
      where: { id: onboardingId, companyId: user.companyId },
    });
    if (!rec) throw new NotFoundException('Onboarding record not found.');

    if (!isManagementRole(user.role) && rec.employeeId !== user.id) {
      throw new ForbiddenException('Not authorized to access this document.');
    }

    const items = Array.isArray((rec.documents as any)?.items) ? (rec.documents as any).items : [];
    const doc = items.find((item: any) => item.id === docId);
    if (!doc) {
      throw new NotFoundException('Document file not found.');
    }

    let bytes: Buffer | null = null;
    if (typeof doc.storage_key === 'string' && doc.storage_key) {
      bytes = await this.storage.readBytes(doc.storage_key);
      if (!bytes) {
        throw new NotFoundException('Document file not found.');
      }
    } else if (doc.data_url) {
      const parsed = parseDataUrl(String(doc.data_url));
      if (!parsed) {
        throw new BadRequestException('Invalid stored document encoding.');
      }
      bytes = parsed.bytes;
    } else {
      throw new NotFoundException('Document file not found.');
    }

    const verifiedMime = detectVerifiedMime(bytes, ALLOWED_DOC_MIMES);
    if (!verifiedMime) {
      throw new BadRequestException('Stored document failed binary signature verification.');
    }

    return {
      mime: verifiedMime,
      fileName: sanitizeDownloadFilename(doc.file_name, 'document'),
      bytes,
    };
  }
}
