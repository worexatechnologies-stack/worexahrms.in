import { fromCents, toCents } from './salary.calculator';

export interface PayrollSummaryInput {
  basicSalary: number | string;
  allowances: number | string;
  deductions: number | string;
  netSalary: number | string;
  status: string;
}

export interface PayrollAggregateSummary {
  total_records: number;
  draft_count: number;
  published_count: number;
  total_basic: number;
  total_allowances: number;
  total_deductions: number;
  total_net: number;
}

/**
 * O(n) single-pass cent-exact payroll aggregation without floating-point drift.
 */
export function summarizePayrollRecords(
  records: readonly PayrollSummaryInput[],
): PayrollAggregateSummary {
  let basicCents = 0;
  let allowCents = 0;
  let dedCents = 0;
  let netCents = 0;
  let draftCount = 0;
  let publishedCount = 0;

  for (const r of records) {
    basicCents += toCents(r.basicSalary);
    allowCents += toCents(r.allowances);
    dedCents += toCents(r.deductions);
    netCents += toCents(r.netSalary);
    if (r.status === 'draft') draftCount++;
    else publishedCount++;
  }

  return {
    total_records: records.length,
    draft_count: draftCount,
    published_count: publishedCount,
    total_basic: fromCents(basicCents),
    total_allowances: fromCents(allowCents),
    total_deductions: fromCents(dedCents),
    total_net: fromCents(netCents),
  };
}
