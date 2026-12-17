import { fromCents, toCents } from '@hrms/shared-utils';
import type { PayslipPreviewData } from '../components/PayslipPreviewPaper';

export const PAYSLIP_MONTH_NAMES = [
  '',
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

export type PayrollStudioMode = 'single' | 'bulk' | 'edit';

export interface SinglePayrollFormState {
  employee_id: string;
  month: number;
  year: number;
  basic_salary: string;
  allowances: string;
  epf_deduction: string;
  pt_deduction: string;
  esic_deduction: string;
  lop_days: string;
  lop_deduction: string;
  other_deductions: string;
  status: string;
}

export interface EditPayrollFormState {
  id: string;
  basic_salary: string;
  allowances: string;
  epf_deduction: string;
  pt_deduction: string;
  esic_deduction: string;
  lop_days: string;
  lop_deduction: string;
  other_deductions: string;
}

export interface ComputedPayrollFormTotals {
  basic: number;
  allowances: number;
  gross: number;
  epf: number;
  pt: number;
  esic: number;
  lopDays: number;
  lop: number;
  other: number;
  statutory: number;
  deductions: number;
  net: number;
}

export function createEmptySingleForm(
  month: number,
  year: number,
): SinglePayrollFormState {
  return {
    employee_id: '',
    month,
    year,
    basic_salary: '',
    allowances: '',
    epf_deduction: '',
    pt_deduction: '',
    esic_deduction: '',
    lop_days: '',
    lop_deduction: '',
    other_deductions: '',
    status: 'draft',
  };
}

export function hasAnySingleFormInput(form: SinglePayrollFormState): boolean {
  return Boolean(
    form.employee_id.trim() !== '' ||
      form.basic_salary.trim() !== '' ||
      form.allowances.trim() !== '' ||
      form.epf_deduction.trim() !== '' ||
      form.pt_deduction.trim() !== '' ||
      form.esic_deduction.trim() !== '' ||
      form.lop_days.trim() !== '' ||
      form.lop_deduction.trim() !== '' ||
      form.other_deductions.trim() !== '',
  );
}

export function computePayrollFormTotals(
  f: Pick<
    SinglePayrollFormState,
    | 'basic_salary'
    | 'allowances'
    | 'epf_deduction'
    | 'pt_deduction'
    | 'esic_deduction'
    | 'lop_days'
    | 'lop_deduction'
    | 'other_deductions'
  >,
): ComputedPayrollFormTotals {
  const basicCents = Math.max(0, toCents(f.basic_salary || 0));
  const allowancesCents = Math.max(0, toCents(f.allowances || 0));
  const grossCents = basicCents + allowancesCents;
  const epfCents = Math.max(0, toCents(f.epf_deduction || 0));
  const ptCents = Math.max(0, toCents(f.pt_deduction || 0));
  const esicCents = Math.max(0, toCents(f.esic_deduction || 0));
  const lopCents = Math.max(0, toCents(f.lop_deduction || 0));
  const otherCents = Math.max(0, toCents(f.other_deductions || 0));
  const statutoryCents = epfCents + ptCents + esicCents;
  const totalDedCents = statutoryCents + lopCents + otherCents;

  return {
    basic: fromCents(basicCents),
    allowances: fromCents(allowancesCents),
    gross: fromCents(grossCents),
    epf: fromCents(epfCents),
    pt: fromCents(ptCents),
    esic: fromCents(esicCents),
    lopDays: Math.max(0, Number(f.lop_days || 0)),
    lop: fromCents(lopCents),
    other: fromCents(otherCents),
    statutory: fromCents(statutoryCents),
    deductions: fromCents(totalDedCents),
    net: fromCents(grossCents - totalDedCents),
  };
}

function computeEffectiveWorkdays(month: number, year: number, lopDays: number): string {
  const m = Number(month);
  const y = Number(year);
  const totalCalendarDays =
    m >= 1 && m <= 12 && y > 0 ? new Date(Date.UTC(y, m, 0)).getUTCDate() : 30;
  const effective = Math.max(0, totalCalendarDays - Math.max(0, Number(lopDays || 0)));
  return Number.isInteger(effective) ? String(effective) : effective.toFixed(1);
}

function readEmpStat(
  record: any,
  emp: any,
  recordKey: string,
  ...compKeys: string[]
): string {
  const fromRec = record?.[recordKey];
  if (fromRec !== undefined && fromRec !== null && String(fromRec).trim() !== '') {
    return String(fromRec).trim();
  }
  const comp = emp?.compensation_details;
  if (comp && typeof comp === 'object') {
    for (const key of compKeys) {
      const v = comp[key];
      if (v !== undefined && v !== null && String(v).trim() !== '') {
        return String(v).trim();
      }
    }
  }
  return '';
}

export function buildPayslipPreviewContext(args: {
  mode: PayrollStudioMode;
  previewSource: 'form' | 'ledger';
  companyName: string;
  employees: any[];
  editingRecord: any | null;
  editTotals: ComputedPayrollFormTotals;
  selectedLedgerRecord: any | null;
  singleEmployee: any | null;
  singleForm: SinglePayrollFormState;
  singleTotals: ComputedPayrollFormTotals;
}): {
  data: PayslipPreviewData | null;
  savedRecordId: string | null;
  subtitle: string;
} {
  const {
    mode,
    previewSource,
    companyName,
    employees,
    editingRecord,
    editTotals,
    selectedLedgerRecord,
    singleEmployee,
    singleForm,
    singleTotals,
  } = args;

  if (mode === 'edit' && editingRecord) {
    const linkedEmp =
      employees.find((e) => String(e.id) === String(editingRecord.employee_id)) || null;
    return {
      savedRecordId: String(editingRecord.id),
      subtitle: `${PAYSLIP_MONTH_NAMES[editingRecord.month]} ${editingRecord.year} · ${editingRecord.status === 'published' ? 'Published' : 'Draft adjustment'}`,
      data: {
        employeeName: editingRecord.employee_name || linkedEmp?.name || '',
        employeeCode: editingRecord.employee_code || linkedEmp?.employee_code || '',
        designation: editingRecord.designation || linkedEmp?.designation || '',
        department: editingRecord.department || linkedEmp?.department || '',
        joiningDate: editingRecord.joining_date || linkedEmp?.joining_date || null,
        branch:
          editingRecord.branch ||
          linkedEmp?.employment_details?.work_location ||
          linkedEmp?.branch ||
          null,
        employmentType: editingRecord.employment_type || linkedEmp?.employment_type || null,
        bankName: readEmpStat(editingRecord, linkedEmp, 'bank_name', 'bank_name', 'bankName'),
        bankAccount: readEmpStat(
          editingRecord,
          linkedEmp,
          'bank_account',
          'bank_account',
          'bankAccount',
          'account_number',
        ),
        panNumber: readEmpStat(editingRecord, linkedEmp, 'pan_number', 'pan_number', 'panNumber'),
        pfNo: readEmpStat(editingRecord, linkedEmp, 'pf_no', 'pf_no', 'pf_number', 'pfNo'),
        pfUan: readEmpStat(editingRecord, linkedEmp, 'pf_uan', 'uan', 'pf_uan', 'pfUan'),
        esiNumber: readEmpStat(
          editingRecord,
          linkedEmp,
          'esi_number',
          'esi_number',
          'esic_number',
          'esiNumber',
        ),
        effectiveWorkdays: computeEffectiveWorkdays(
          Number(editingRecord.month),
          Number(editingRecord.year),
          editTotals.lopDays,
        ),
        month: Number(editingRecord.month),
        year: Number(editingRecord.year),
        basicSalary: editTotals.basic,
        allowances: editTotals.allowances,
        hasBasicEntry: editTotals.basic > 0,
        hasAllowancesEntry: editTotals.allowances > 0,
        hasLopEntry: true,
        epfDeduction: editTotals.epf,
        ptDeduction: editTotals.pt,
        esicDeduction: editTotals.esic,
        lopDays: editTotals.lopDays,
        lopDeduction: editTotals.lop,
        otherDeductions: editTotals.other,
        deductions: editTotals.deductions,
        status: editingRecord.status,
        companyName,
      },
    };
  }

  const hasSingleInput = hasAnySingleFormInput(singleForm);

  if (
    selectedLedgerRecord &&
    (mode === 'bulk' || previewSource === 'ledger' || !hasSingleInput)
  ) {
    const linkedEmp =
      employees.find((e) => String(e.id) === String(selectedLedgerRecord.employee_id)) || null;
    const basicVal = Number(selectedLedgerRecord.basic_salary ?? 0);
    const allowancesVal = Number(selectedLedgerRecord.allowances ?? 0);
    const lopDaysVal = Number(selectedLedgerRecord.lop_days ?? 0);
    return {
      savedRecordId: String(selectedLedgerRecord.id),
      subtitle: `${PAYSLIP_MONTH_NAMES[selectedLedgerRecord.month]} ${selectedLedgerRecord.year} · ${selectedLedgerRecord.status === 'published' ? 'Published' : 'Draft record'}`,
      data: {
        employeeName: selectedLedgerRecord.employee_name || linkedEmp?.name || '',
        employeeCode: selectedLedgerRecord.employee_code || linkedEmp?.employee_code || '',
        designation: selectedLedgerRecord.designation || linkedEmp?.designation || '',
        department: selectedLedgerRecord.department || linkedEmp?.department || '',
        joiningDate: selectedLedgerRecord.joining_date || linkedEmp?.joining_date || null,
        branch:
          selectedLedgerRecord.branch ||
          linkedEmp?.employment_details?.work_location ||
          linkedEmp?.branch ||
          null,
        employmentType: selectedLedgerRecord.employment_type || linkedEmp?.employment_type || null,
        bankName: readEmpStat(
          selectedLedgerRecord,
          linkedEmp,
          'bank_name',
          'bank_name',
          'bankName',
        ),
        bankAccount: readEmpStat(
          selectedLedgerRecord,
          linkedEmp,
          'bank_account',
          'bank_account',
          'bankAccount',
          'account_number',
        ),
        panNumber: readEmpStat(
          selectedLedgerRecord,
          linkedEmp,
          'pan_number',
          'pan_number',
          'panNumber',
        ),
        pfNo: readEmpStat(
          selectedLedgerRecord,
          linkedEmp,
          'pf_no',
          'pf_no',
          'pf_number',
          'pfNo',
        ),
        pfUan: readEmpStat(selectedLedgerRecord, linkedEmp, 'pf_uan', 'uan', 'pf_uan', 'pfUan'),
        esiNumber: readEmpStat(
          selectedLedgerRecord,
          linkedEmp,
          'esi_number',
          'esi_number',
          'esic_number',
          'esiNumber',
        ),
        effectiveWorkdays: computeEffectiveWorkdays(
          Number(selectedLedgerRecord.month),
          Number(selectedLedgerRecord.year),
          lopDaysVal,
        ),
        month: Number(selectedLedgerRecord.month),
        year: Number(selectedLedgerRecord.year),
        basicSalary: basicVal,
        allowances: allowancesVal,
        hasBasicEntry: basicVal > 0,
        hasAllowancesEntry: allowancesVal > 0,
        hasLopEntry: true,
        epfDeduction: Number(selectedLedgerRecord.epf_deduction ?? 0),
        ptDeduction: Number(selectedLedgerRecord.pt_deduction ?? 0),
        esicDeduction: Number(selectedLedgerRecord.esic_deduction ?? 0),
        lopDays: lopDaysVal,
        lopDeduction: Number(selectedLedgerRecord.lop_deduction ?? 0),
        otherDeductions: Number(selectedLedgerRecord.other_deductions ?? 0),
        deductions: Number(selectedLedgerRecord.deductions ?? 0),
        status: selectedLedgerRecord.status,
        companyName,
      },
    };
  }

  if (mode === 'single' && hasSingleInput) {
    const hasBasicInput = singleForm.basic_salary.trim() !== '';
    const hasAllowancesInput =
      singleForm.allowances.trim() !== '' && singleTotals.allowances > 0;
    const hasLopInput = singleForm.lop_days.trim() !== '' || Boolean(singleEmployee);
    return {
      savedRecordId: null,
      subtitle: `${PAYSLIP_MONTH_NAMES[Number(singleForm.month)] || 'Month'} ${singleForm.year} · ${singleForm.status === 'published' ? 'Ready to publish' : 'Live draft'}`,
      data: {
        employeeName: singleEmployee?.name || '',
        employeeCode: singleEmployee?.employee_code || '',
        designation: singleEmployee?.designation || '',
        department: singleEmployee?.department || '',
        joiningDate: singleEmployee?.joining_date || null,
        branch:
          singleEmployee?.employment_details?.work_location ||
          singleEmployee?.branch ||
          null,
        employmentType: singleEmployee?.employment_type || null,
        bankName: readEmpStat(null, singleEmployee, 'bank_name', 'bank_name', 'bankName'),
        bankAccount: readEmpStat(
          null,
          singleEmployee,
          'bank_account',
          'bank_account',
          'bankAccount',
          'account_number',
        ),
        panNumber: readEmpStat(null, singleEmployee, 'pan_number', 'pan_number', 'panNumber'),
        pfNo: readEmpStat(null, singleEmployee, 'pf_no', 'pf_no', 'pf_number', 'pfNo'),
        pfUan: readEmpStat(null, singleEmployee, 'pf_uan', 'uan', 'pf_uan', 'pfUan'),
        esiNumber: readEmpStat(
          null,
          singleEmployee,
          'esi_number',
          'esi_number',
          'esic_number',
          'esiNumber',
        ),
        effectiveWorkdays: hasLopInput
          ? computeEffectiveWorkdays(
              Number(singleForm.month),
              Number(singleForm.year),
              singleTotals.lopDays,
            )
          : '',
        month: Number(singleForm.month),
        year: Number(singleForm.year),
        basicSalary: singleTotals.basic,
        allowances: singleTotals.allowances,
        hasBasicEntry: hasBasicInput && singleTotals.basic >= 0,
        hasAllowancesEntry: hasAllowancesInput,
        hasLopEntry: hasLopInput,
        epfDeduction: singleTotals.epf,
        ptDeduction: singleTotals.pt,
        esicDeduction: singleTotals.esic,
        lopDays: singleTotals.lopDays,
        lopDeduction: singleTotals.lop,
        otherDeductions: singleTotals.other,
        deductions: singleTotals.deductions,
        status: singleForm.status,
        companyName,
      },
    };
  }

  return { savedRecordId: null, data: null, subtitle: 'Awaiting details' };
}
