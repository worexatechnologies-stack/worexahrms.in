import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AuthenticatedUser } from '../../../../core/decorators/current-user.decorator';
import { AuditService } from '../../../../infrastructure/logging/audit.service';
import { formatDateIst, formatDateTimeIst, isUuid } from '../../../../shared/utils/response.util';
import {
  DOCUMENTS_REPOSITORY,
  HrLetterRecord,
  IDocumentsRepository,
} from '../../domain/interfaces/documents-repository.interface';
import {
  CreateHrLetterDto,
  ListHrLettersQueryDto,
  UpdateHrLetterDto,
} from '../dto/documents.dto';

export interface LetterTemplateDescriptor {
  id: string;
  label: string;
  description: string;
}

const TEMPLATES: LetterTemplateDescriptor[] = [
  { id: 'offer', label: 'Offer Letter', description: 'Employment offer and joining terms' },
  { id: 'experience', label: 'Experience Letter', description: 'Employment and service confirmation' },
  { id: 'relieving', label: 'Relieving Letter', description: 'Formal release from duties upon separation' },
  { id: 'increment', label: 'Increment Letter', description: 'Salary revision and increment confirmation' },
  { id: 'designation_change', label: 'Designation Change Letter', description: 'Role promotion or title update notice' },
  { id: 'showcause', label: 'Show Cause Letter', description: 'Formal notice requesting written explanation' },
  { id: 'warning', label: 'Warning Letter', description: 'Official disciplinary caution and review notice' },
  { id: 'termination', label: 'Termination Letter', description: 'Formal notice of employment separation' },
  { id: 'exit_form', label: 'Exit Form', description: 'Separation checklist and departmental clearance' },
];

const DEFAULT_SUBJECTS: Record<string, string> = {
  offer: 'Offer of Employment',
  experience: 'Experience Certificate',
  relieving: 'Relieving Letter',
  increment: 'Salary Increment Letter',
  designation_change: 'Designation Change Letter',
  showcause: 'Show Cause Notice',
  warning: 'Official Written Warning Letter',
  termination: 'Notice of Employment Termination',
  exit_form: 'Employee Exit & Clearance Form',
};

function parseDateOnly(raw?: string | null): Date | null {
  if (!raw || !String(raw).trim()) return null;
  const trimmed = String(raw).trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    throw new BadRequestException('Invalid letter_date format (expected YYYY-MM-DD).');
  }
  const parsed = new Date(`${trimmed}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime())) {
    throw new BadRequestException('Invalid letter_date value.');
  }
  return parsed;
}

function sanitizeOverrideValue(val: unknown, depth = 0): unknown {
  if (depth > 4 || val === undefined || val === null) return val ?? null;
  if (typeof val === 'string') return val.slice(0, 6000);
  if (typeof val === 'number' || typeof val === 'boolean') return val;
  if (Array.isArray(val)) {
    return val.slice(0, 50).map((item) => sanitizeOverrideValue(item, depth + 1));
  }
  if (typeof val === 'object') {
    const cleanObj: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(val as Record<string, unknown>)) {
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
      const sanitized = sanitizeOverrideValue(item, depth + 1);
      if (sanitized !== undefined) cleanObj[key] = sanitized;
    }
    return cleanObj;
  }
  return undefined;
}

function sanitizeFormValues(raw: Record<string, unknown> | undefined): Record<string, unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
    if (v === undefined) continue;
    if (k === 'custom_overrides') {
      clean[k] = v && typeof v === 'object' ? sanitizeOverrideValue(v, 0) : null;
      continue;
    }
    if (typeof v === 'string') {
      clean[k] = v.slice(0, 4000);
    } else if (typeof v === 'number' || typeof v === 'boolean' || v === null) {
      clean[k] = v;
    } else {
      clean[k] = String(v).slice(0, 4000);
    }
  }
  return clean;
}

function mapLetterResponse(record: HrLetterRecord) {
  return {
    id: record.id,
    employee_id: record.employeeId,
    employee_name: record.employee?.name ?? 'Unknown',
    employee_code: record.employee?.employeeCode ?? '',
    employee_email: record.employee?.email ?? '',
    department: record.employee?.department ?? '',
    designation: record.employee?.designation ?? '',
    template_type: record.templateType,
    subject: record.subject,
    letter_date: record.letterDate ? formatDateIst(record.letterDate) : null,
    status: record.status,
    form_values: record.formValues ?? {},
    created_by: record.createdBy,
    updated_by: record.updatedBy,
    issued_at: record.issuedAt ? formatDateTimeIst(record.issuedAt) : null,
    created_at: formatDateTimeIst(record.createdAt),
    updated_at: formatDateTimeIst(record.updatedAt),
  };
}

@Injectable()
export class DocumentsService {
  constructor(
    @Inject(DOCUMENTS_REPOSITORY) private readonly repo: IDocumentsRepository,
    private readonly auditService: AuditService,
  ) {}

  getLetterTemplates(user: AuthenticatedUser) {
    return {
      company_name: user.companyName,
      company_slug: user.companySlug,
      templates: TEMPLATES,
    };
  }

  async listLetters(user: AuthenticatedUser, query: ListHrLettersQueryDto) {
    const page = Math.max(1, Number(query.page || 1));
    const perPage = Math.min(200, Math.max(1, Number(query.per_page || 50)));
    const { items, total } = await this.repo.findManyAndCount({
      companyId: user.companyId,
      templateType: query.template_type,
      employeeId: query.employee_id,
      status: query.status,
      search: query.search?.trim() || undefined,
      page,
      perPage,
    });

    return {
      letters: items.map(mapLetterResponse),
      pagination: {
        page,
        per_page: perPage,
        total,
        total_pages: Math.max(1, Math.ceil(total / perPage)),
      },
    };
  }

  async getLetter(user: AuthenticatedUser, id: string) {
    if (!isUuid(id)) {
      throw new BadRequestException('Invalid HR letter ID.');
    }
    const record = await this.repo.findById(user.companyId, id);
    if (!record) {
      throw new NotFoundException('HR letter record not found.');
    }
    return mapLetterResponse(record);
  }

  async createLetter(user: AuthenticatedUser, dto: CreateHrLetterDto) {
    if (!isUuid(dto.employee_id)) {
      throw new BadRequestException('Invalid employee ID.');
    }
    const empExists = await this.repo.employeeExistsInCompany(
      user.companyId,
      dto.employee_id,
    );
    if (!empExists) {
      throw new NotFoundException('Employee not found.');
    }

    const formValues = sanitizeFormValues(dto.form_values);
    const rawDate =
      dto.letter_date ??
      (typeof formValues.letter_date === 'string' ? formValues.letter_date : undefined);
    const letterDate = parseDateOnly(rawDate);
    const status = dto.status === 'issued' ? 'issued' : 'draft';
    const subject =
      dto.subject?.trim() || DEFAULT_SUBJECTS[dto.template_type] || 'HR Letter';

    const created = await this.repo.create({
      companyId: user.companyId,
      employeeId: dto.employee_id,
      templateType: dto.template_type,
      subject,
      letterDate,
      status,
      formValues,
      createdBy: user.name || user.email || user.id,
      updatedBy: user.name || user.email || user.id,
      issuedAt: status === 'issued' ? new Date() : null,
    });

    await this.auditService.log({
      companyId: user.companyId,
      actorId: user.id,
      actorRole: user.role,
      action: 'hr_letter.created',
      entityType: 'hr_letter',
      entityId: created.id,
      details: {
        employee_id: created.employeeId,
        template_type: created.templateType,
        status: created.status,
        subject: created.subject,
      },
    });

    return mapLetterResponse(created);
  }

  async updateLetter(user: AuthenticatedUser, id: string, dto: UpdateHrLetterDto) {
    if (!isUuid(id)) {
      throw new BadRequestException('Invalid HR letter ID.');
    }
    const existing = await this.repo.findById(user.companyId, id);
    if (!existing) {
      throw new NotFoundException('HR letter record not found.');
    }

    const nextFormValues =
      dto.form_values !== undefined ? sanitizeFormValues(dto.form_values) : undefined;
    const rawDate =
      dto.letter_date !== undefined
        ? dto.letter_date
        : nextFormValues && typeof nextFormValues.letter_date === 'string'
          ? nextFormValues.letter_date
          : undefined;
    const letterDate = rawDate !== undefined ? parseDateOnly(rawDate) : undefined;

    const nextStatus = dto.status;
    const nextIssuedAt =
      nextStatus === 'issued' && !existing.issuedAt
        ? new Date()
        : nextStatus === 'draft'
          ? null
          : undefined;

    const updated = await this.repo.update(user.companyId, id, {
      templateType: dto.template_type,
      subject: dto.subject !== undefined ? dto.subject.trim() : undefined,
      letterDate,
      status: nextStatus,
      formValues: nextFormValues,
      issuedAt: nextIssuedAt,
      updatedBy: user.name || user.email || user.id,
    });

    await this.auditService.log({
      companyId: user.companyId,
      actorId: user.id,
      actorRole: user.role,
      action: 'hr_letter.updated',
      entityType: 'hr_letter',
      entityId: updated.id,
      details: {
        template_type: updated.templateType,
        status: updated.status,
        subject: updated.subject,
      },
    });

    return mapLetterResponse(updated);
  }

  async deleteLetter(user: AuthenticatedUser, id: string) {
    if (!isUuid(id)) {
      throw new BadRequestException('Invalid HR letter ID.');
    }
    const existing = await this.repo.findById(user.companyId, id);
    if (!existing) {
      throw new NotFoundException('HR letter record not found.');
    }

    await this.repo.delete(user.companyId, id);

    await this.auditService.log({
      companyId: user.companyId,
      actorId: user.id,
      actorRole: user.role,
      action: 'hr_letter.deleted',
      entityType: 'hr_letter',
      entityId: id,
      details: {
        employee_id: existing.employeeId,
        template_type: existing.templateType,
        subject: existing.subject,
      },
    });

    return { deleted: true, id };
  }
}
