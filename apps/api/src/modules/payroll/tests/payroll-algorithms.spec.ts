import { computeNetSalary, numWordsInr } from '../algorithms/salary.calculator';
import {
  computeBengaluruSalary,
  computeEpfDeduction,
  computeEsicDeduction,
  computeKarnatakaPt,
  computeProRatedAbsenceDeduction,
} from '../algorithms/deductions.calculator';
import { summarizePayrollRecords } from '../algorithms/payroll-summary.algorithm';

describe('payroll algorithms & Bengaluru statutory deductions', () => {
  it('avoids floating-point precision drift in net salary calculation', () => {
    const res = computeNetSalary('0.10', '0.20', '0.05');
    expect(res.net).toBe(0.25);
    expect(numWordsInr(53750)).toContain('fifty three thousand');
  });

  it('computes pro-rated absence deductions cleanly', () => {
    expect(computeProRatedAbsenceDeduction(30000, 30, 2)).toBe(2000);
    expect(computeProRatedAbsenceDeduction(30000, 0, 2)).toBe(0);
  });

  it('enforces Karnataka Professional Tax slabs including February ₹300 cap adjustment', () => {
    expect(computeKarnatakaPt(24999, 11)).toBe(0);
    expect(computeKarnatakaPt(25000, 11)).toBe(200);
    expect(computeKarnatakaPt(50000, 2)).toBe(300);
  });

  it('computes EPF and ESIC (<= ₹21,000) accurately', () => {
    expect(computeEpfDeduction(40000, 'capped_15k')).toBe(1800);
    expect(computeEpfDeduction(40000, 'capped_25k')).toBe(3000);
    expect(computeEpfDeduction(40000, 'actual_basic')).toBe(4800);
    expect(computeEpfDeduction(40000, 'exempt')).toBe(0);

    expect(computeEsicDeduction(18000)).toBe(135);
    expect(computeEsicDeduction(21001)).toBe(0);
  });

  it('computes itemized Bengaluru deductions including LOP and other deductions', () => {
    const decSlip = computeBengaluruSalary({
      basicSalary: 30000,
      allowances: 10000,
      month: 12,
      year: 2026,
      lopDays: 0,
      otherDeductions: 300,
      epfMode: 'capped_15k',
    });

    expect(decSlip.gross).toBe(40000);
    expect(decSlip.epfDeduction).toBe(1800);
    expect(decSlip.ptDeduction).toBe(200);
    expect(decSlip.esicDeduction).toBe(0);
    expect(decSlip.otherDeductions).toBe(300);
    expect(decSlip.deductions).toBe(2300);
    expect(decSlip.net).toBe(37700);

    const febEsicSlip = computeBengaluruSalary({
      basicSalary: 15000,
      allowances: 3000,
      month: 2,
      year: 2026,
      epfMode: 'capped_15k',
    });
    expect(febEsicSlip.epfDeduction).toBe(1800);
    expect(febEsicSlip.esicDeduction).toBe(135);
    expect(febEsicSlip.ptDeduction).toBe(0);
    expect(febEsicSlip.deductions).toBe(1935);
    expect(febEsicSlip.net).toBe(16065);
  });

  it('aggregates large payroll batches deterministically without drift', () => {
    const batch = Array.from({ length: 1000 }, (_, idx) => ({
      basicSalary: '10000.10',
      allowances: '500.20',
      deductions: '100.05',
      netSalary: '10400.25',
      status: idx % 2 === 0 ? 'draft' : 'published',
    }));

    const summary = summarizePayrollRecords(batch);
    expect(summary.total_records).toBe(1000);
    expect(summary.draft_count).toBe(500);
    expect(summary.published_count).toBe(500);
    expect(summary.total_net).toBe(10400250);
  });
});
