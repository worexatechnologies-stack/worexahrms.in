export const DOCUMENTS_REPOSITORY = Symbol('DOCUMENTS_REPOSITORY');

export const HR_LETTER_TEMPLATE_IDS = [
  'offer',
  'experience',
  'relieving',
  'increment',
  'designation_change',
  'showcause',
  'warning',
  'termination',
  'exit_form',
] as const;

export type HrLetterTemplateId = (typeof HR_LETTER_TEMPLATE_IDS)[number];

export const HR_LETTER_STATUSES = ['draft', 'issued'] as const;
export type HrLetterStatus = (typeof HR_LETTER_STATUSES)[number];

export interface HrLetterEmployeeSummary {
  id: string;
  name: string;
  employeeCode: string;
  email: string;
  department: string | null;
  designation: string | null;
}

export interface HrLetterRecord {
  id: string;
  companyId: string;
  employeeId: string;
  templateType: string;
  subject: string;
  letterDate: Date | null;
  status: string;
  formValues: Record<string, unknown>;
  createdBy: string | null;
  updatedBy: string | null;
  issuedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  employee?: HrLetterEmployeeSummary | null;
}

export interface HrLetterListFilter {
  companyId: string;
  templateType?: string;
  employeeId?: string;
  status?: string;
  search?: string;
  page: number;
  perPage: number;
}

export interface CreateHrLetterData {
  companyId: string;
  employeeId: string;
  templateType: string;
  subject: string;
  letterDate: Date | null;
  status: string;
  formValues: Record<string, unknown>;
  createdBy: string | null;
  updatedBy: string | null;
  issuedAt: Date | null;
}

export interface UpdateHrLetterData {
  templateType?: string;
  subject?: string;
  letterDate?: Date | null;
  status?: string;
  formValues?: Record<string, unknown>;
  updatedBy: string | null;
  issuedAt?: Date | null;
}

export interface IDocumentsRepository {
  employeeExistsInCompany(companyId: string, employeeId: string): Promise<boolean>;
  findManyAndCount(
    filter: HrLetterListFilter,
  ): Promise<{ items: HrLetterRecord[]; total: number }>;
  findById(companyId: string, id: string): Promise<HrLetterRecord | null>;
  create(data: CreateHrLetterData): Promise<HrLetterRecord>;
  update(companyId: string, id: string, data: UpdateHrLetterData): Promise<HrLetterRecord>;
  delete(companyId: string, id: string): Promise<void>;
}
