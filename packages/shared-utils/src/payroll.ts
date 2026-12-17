export type EpfCalculationMode =
  | 'capped_15k'
  | 'capped_25k'
  | 'actual_basic'
  | 'exempt';

export interface StatutoryPayrollInput {
  basicSalary: number | string | null | undefined;
  allowances?: number | string | null | undefined;
  month: number;
  year: number;
  lopDays?: number | string | null | undefined;
  otherDeductions?: number | string | null | undefined;
  epfMode?: EpfCalculationMode;
  applyPt?: boolean;
  applyEsic?: boolean;
  /** Optional explicit overrides (in rupees) if HR manually edits an itemized figure. */
  overrides?: {
    epfDeduction?: number;
    ptDeduction?: number;
    esicDeduction?: number;
    lopDeduction?: number;
  };
}

export interface ItemizedPayrollBreakdown {
  basic: number;
  allowances: number;
  gross: number;
  lopDays: number;
  lopDeduction: number;
  earnedBasic: number;
  earnedGross: number;
  epfDeduction: number;
  ptDeduction: number;
  esicDeduction: number;
  otherDeductions: number;
  deductions: number;
  net: number;
}

export function toCents(val: number | string | null | undefined): number {
  const num = Number(val ?? 0);
  if (!Number.isFinite(num)) return 0;
  return Math.round(num * 100);
}

export function fromCents(cents: number): number {
  return Number((cents / 100).toFixed(2));
}

export function daysInMonth(month: number, year: number): number {
  if (!Number.isInteger(month) || month < 1 || month > 12 || !Number.isInteger(year)) {
    return 30;
  }
  return new Date(year, month, 0).getDate();
}

/**
 * Pure deterministic cent-exact net salary calculation.
 */
export function computeNetSalary(
  basic: unknown,
  allowances: unknown,
  deductions: unknown,
): { basic: number; allowances: number; deductions: number; net: number } {
  const b = toCents(basic as number | string);
  const a = toCents(allowances as number | string);
  const d = toCents(deductions as number | string);
  return {
    basic: fromCents(b),
    allowances: fromCents(a),
    deductions: fromCents(d),
    net: fromCents(b + a - d),
  };
}

export function computeProRatedAbsenceDeduction(
  salaryBase: number,
  workingDaysInMonth: number,
  unpaidAbsentDays: number,
): number {
  if (workingDaysInMonth <= 0 || unpaidAbsentDays <= 0 || salaryBase <= 0) return 0;
  const baseCents = toCents(salaryBase);
  const perDayCents = baseCents / workingDaysInMonth;
  return fromCents(Math.min(baseCents, Math.round(perDayCents * unpaidAbsentDays)));
}

/**
 * Karnataka Professional Tax (PT) monthly slab:
 * - Gross < ₹25,000: ₹0 (Exempt)
 * - Gross >= ₹25,000: ₹200/month (₹300 in February; ₹2,500/year annual cap)
 */
export function computeKarnatakaPt(monthlyGross: number, month: number): number {
  if (!Number.isFinite(monthlyGross) || monthlyGross < 25000) return 0;
  return month === 2 ? 300 : 200;
}

/**
 * EPF employee share (12% of eligible basic wage, rounded to nearest rupee per EPFO rules).
 */
export function computeEpfDeduction(
  earnedBasic: number,
  mode: EpfCalculationMode = 'capped_15k',
): number {
  if (!Number.isFinite(earnedBasic) || earnedBasic <= 0 || mode === 'exempt') return 0;
  let eligibleWage = earnedBasic;
  if (mode === 'capped_15k') eligibleWage = Math.min(earnedBasic, 15000);
  else if (mode === 'capped_25k') eligibleWage = Math.min(earnedBasic, 25000);
  return Math.round(eligibleWage * 0.12);
}

/**
 * ESIC employee share: 0.75% of gross wages (rounded up to next rupee) when monthly gross <= ₹21,000.
 */
export function computeEsicDeduction(monthlyGross: number): number {
  if (!Number.isFinite(monthlyGross) || monthlyGross <= 0 || monthlyGross > 21000) return 0;
  return Math.ceil(monthlyGross * 0.0075);
}

/**
 * Karnataka Labour Welfare Fund (LWF): ₹50 employee deduction once annually in December.
 */
export function computeKarnatakaLwf(monthlyGross: number, month: number): number {
  if (!Number.isFinite(monthlyGross) || monthlyGross <= 0) return 0;
  return month === 12 ? 50 : 0;
}

/**
 * Computes full Bengaluru / Karnataka itemized salary breakdown with cent-exact arithmetic.
 */
export function computeBengaluruSalary(
  input: StatutoryPayrollInput,
): ItemizedPayrollBreakdown {
  const basicCents = Math.max(0, toCents(input.basicSalary));
  const allowancesCents = Math.max(0, toCents(input.allowances));
  const grossCents = basicCents + allowancesCents;
  const basic = fromCents(basicCents);
  const allowances = fromCents(allowancesCents);
  const gross = fromCents(grossCents);

  const rawLopDays = Number(input.lopDays ?? 0);
  const lopDays =
    Number.isFinite(rawLopDays) && rawLopDays > 0
      ? Number(Math.min(31, rawLopDays).toFixed(2))
      : 0;
  const totalDays = daysInMonth(input.month, input.year);

  const computedLopDeduction = computeProRatedAbsenceDeduction(gross, totalDays, lopDays);
  const lopDeductionCents =
    input.overrides?.lopDeduction !== undefined
      ? Math.max(0, toCents(input.overrides.lopDeduction))
      : toCents(computedLopDeduction);

  const earnedGrossCents = Math.max(0, grossCents - lopDeductionCents);
  const earnedBasicCents =
    grossCents > 0
      ? Math.max(0, Math.round(basicCents * (earnedGrossCents / grossCents)))
      : 0;

  const earnedGross = fromCents(earnedGrossCents);
  const earnedBasic = fromCents(earnedBasicCents);

  const epfMode = input.epfMode ?? 'capped_15k';
  const epfCents =
    input.overrides?.epfDeduction !== undefined
      ? Math.max(0, toCents(input.overrides.epfDeduction))
      : toCents(computeEpfDeduction(earnedBasic, epfMode));

  const ptCents =
    input.overrides?.ptDeduction !== undefined
      ? Math.max(0, toCents(input.overrides.ptDeduction))
      : input.applyPt === false
        ? 0
        : toCents(computeKarnatakaPt(earnedGross, input.month));

  const esicCents =
    input.overrides?.esicDeduction !== undefined
      ? Math.max(0, toCents(input.overrides.esicDeduction))
      : input.applyEsic === false
        ? 0
        : toCents(computeEsicDeduction(earnedGross));

  const otherCents = Math.max(0, toCents(input.otherDeductions));

  const totalDeductionCents =
    epfCents + ptCents + esicCents + lopDeductionCents + otherCents;

  return {
    basic,
    allowances,
    gross,
    lopDays,
    lopDeduction: fromCents(lopDeductionCents),
    earnedBasic,
    earnedGross,
    epfDeduction: fromCents(epfCents),
    ptDeduction: fromCents(ptCents),
    esicDeduction: fromCents(esicCents),
    otherDeductions: fromCents(otherCents),
    deductions: fromCents(totalDeductionCents),
    net: fromCents(grossCents - totalDeductionCents),
  };
}

export function numWordsInr(n: number): string {
  const a = [
    '',
    'one',
    'two',
    'three',
    'four',
    'five',
    'six',
    'seven',
    'eight',
    'nine',
    'ten',
    'eleven',
    'twelve',
    'thirteen',
    'fourteen',
    'fifteen',
    'sixteen',
    'seventeen',
    'eighteen',
    'nineteen',
  ];
  const b = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
  const t = (x: number): string =>
    x < 20 ? a[x] : b[Math.floor(x / 10)] + (x % 10 ? ` ${a[x % 10]}` : '');
  const h = (x: number): string =>
    x < 100 ? t(x) : `${a[Math.floor(x / 100)]} hundred${x % 100 ? ` and ${t(x % 100)}` : ''}`;

  if (n === 0) return 'zero';
  let s = '';
  let r = Math.abs(Math.trunc(n));
  if (r >= 1e7) {
    s += `${h(Math.floor(r / 1e7))} crore `;
    r %= 1e7;
  }
  if (r >= 1e5) {
    s += `${h(Math.floor(r / 1e5))} lakh `;
    r %= 1e5;
  }
  if (r >= 1e3) {
    s += `${h(Math.floor(r / 1e3))} thousand `;
    r %= 1e3;
  }
  if (r > 0) s += h(r);
  return s.trim();
}

export function formatInrAmount(amount: number): string {
  return Number(amount || 0).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function formatInrWords(amount: number): string {
  const abs = Math.max(0, Number(amount || 0));
  const rupeeInt = Math.trunc(abs);
  const paise = Math.round((abs - rupeeInt) * 100);
  const titleCase = (str: string) => str.replace(/\b\w/g, (c) => c.toUpperCase());
  const base = `${titleCase(numWordsInr(rupeeInt))} Rupees`;
  const sub = paise > 0 ? ` and ${titleCase(numWordsInr(paise))} Paise` : '';
  return `${amount < 0 ? 'Minus ' : ''}${base}${sub} Only`;
}
