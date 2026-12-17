export interface PayrollDomainEntity {
  id: string;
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
  status: 'draft' | 'published' | string;
  publishedAt?: Date | null;
  createdAt?: Date;
}

export interface EmployeeDomainEntity {
  id: string;
  companyId: string;
  employeeCode: string;
  name: string;
  email: string;
  department?: string | null;
  designation?: string | null;
  reportingManager?: string | null;
  status: string;
  basicSalary: number;
}
