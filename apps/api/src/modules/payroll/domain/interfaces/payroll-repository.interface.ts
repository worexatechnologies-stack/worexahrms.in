export const PAYROLL_REPOSITORY = Symbol('PAYROLL_REPOSITORY');

export interface PayrollEmployeeSummary {
  id: string;
  name: string;
  basicSalary: string | number;
  employeeCode?: string | null;
  department?: string | null;
  designation?: string | null;
  joiningDate?: Date | null;
  branch?: string | null;
  employmentType?: string | null;
  compensationDetails?: Record<string, any> | null;
  employmentDetails?: Record<string, any> | null;
  personalProfile?: Record<string, any> | null;
}

export interface PayrollRecordModel {
  id: string;
  companyId: string;
  employeeId: string;
  month: number;
  year: number;
  basicSalary: string | number;
  allowances: string | number;
  epfDeduction?: string | number;
  ptDeduction?: string | number;
  esicDeduction?: string | number;
  lwfDeduction?: string | number;
  tdsDeduction?: string | number;
  lopDays?: string | number;
  lopDeduction?: string | number;
  otherDeductions?: string | number;
  deductions: string | number;
  netSalary: string | number;
  status: string;
  publishedAt: Date | null;
  createdAt: Date;
  employee?: Partial<PayrollEmployeeSummary> | null;
}

export interface PayrollListFilter {
  companyId: string;
  employeeId?: string;
  excludeDrafts?: boolean;
  year?: number;
  month?: number;
  status?: string;
  includeEmployee?: boolean;
  skip: number;
  take: number;
}

export interface CreatePayrollInput {
  companyId: string;
  employeeId: string;
  month: number;
  year: number;
  basicSalary: number;
  allowances: number;
  epfDeduction?: number;
  ptDeduction?: number;
  esicDeduction?: number;
  lwfDeduction?: number;
  tdsDeduction?: number;
  lopDays?: number;
  lopDeduction?: number;
  otherDeductions?: number;
  deductions: number;
  netSalary: number;
  status: string;
  publishedAt: Date | null;
}

export interface IPayrollRepository {
  findActiveEmployees(companyId: string): Promise<PayrollEmployeeSummary[]>;
  findEmployeeByIdOrLegacy(
    companyId: string,
    id: string,
    isUuidId: boolean,
  ): Promise<PayrollEmployeeSummary | null>;
  findByPeriod(
    companyId: string,
    month: number,
    year: number,
  ): Promise<Array<{ employeeId: string; status: string }>>;
  findExistingForEmployeePeriod(
    companyId: string,
    employeeId: string,
    month: number,
    year: number,
  ): Promise<{ id: string } | null>;
  findManyAndCount(
    filter: PayrollListFilter,
  ): Promise<{ total: number; rows: PayrollRecordModel[] }>;
  findDrafts(
    companyId: string,
    month?: number,
    year?: number,
  ): Promise<PayrollRecordModel[]>;
  findByIdOrLegacy(
    companyId: string,
    id: string,
    isUuidId: boolean,
    includeEmployee?: boolean,
  ): Promise<PayrollRecordModel | null>;
  countMonthlyLopDaysByEmployee?(
    companyId: string,
    month: number,
    year: number,
    employeeIds?: string[],
  ): Promise<Map<string, number>>;
  createWithPayslip(input: CreatePayrollInput): Promise<{ id: string }>;
  createBulkWithPayslips?(
    inputs: CreatePayrollInput[],
  ): Promise<{ createdCount: number; skippedCount: number }>;
  updateById(
    id: string,
    data: {
      basicSalary?: number;
      allowances?: number;
      epfDeduction?: number;
      ptDeduction?: number;
      esicDeduction?: number;
      lwfDeduction?: number;
      tdsDeduction?: number;
      lopDays?: number;
      lopDeduction?: number;
      otherDeductions?: number;
      deductions?: number;
      netSalary?: number;
      status?: string;
      publishedAt?: Date;
    },
  ): Promise<void>;
  claimDraftForPublish?(id: string, companyId: string, publishedAt: Date): Promise<boolean>;
  updateDraftById?(
    id: string,
    companyId: string,
    data: {
      basicSalary?: number;
      allowances?: number;
      epfDeduction?: number;
      ptDeduction?: number;
      esicDeduction?: number;
      lwfDeduction?: number;
      tdsDeduction?: number;
      lopDays?: number;
      lopDeduction?: number;
      otherDeductions?: number;
      deductions?: number;
      netSalary?: number;
      status?: string;
      publishedAt?: Date;
    },
  ): Promise<boolean>;
  deleteDraftById?(id: string, companyId: string): Promise<boolean>;
  deleteById(id: string): Promise<void>;
  hasNotificationEvent(
    companyId: string,
    userId: string,
    eventId: string,
  ): Promise<boolean>;
}
