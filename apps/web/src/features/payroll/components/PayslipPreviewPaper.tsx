'use client';

import React from 'react';
import { formatInrAmount, formatInrWords, fromCents, toCents } from '@hrms/shared-utils';

const LOGO_SRC = '/logo-payslip.png';

const MONTHS = [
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

export interface PayslipPreviewData {
  employeeName?: string;
  employeeCode?: string;
  designation?: string;
  department?: string;
  joiningDate?: string | null;
  branch?: string | null;
  employmentType?: string | null;
  bankName?: string;
  bankAccount?: string;
  panNumber?: string;
  pfNo?: string;
  pfUan?: string;
  esiNumber?: string;
  effectiveWorkdays?: number | string | null;
  month: number;
  year: number;
  basicSalary: number;
  allowances: number;
  hasBasicEntry?: boolean;
  hasAllowancesEntry?: boolean;
  hasLopEntry?: boolean;
  epfDeduction?: number;
  ptDeduction?: number;
  esicDeduction?: number;
  lwfDeduction?: number;
  tdsDeduction?: number;
  lopDays?: number;
  lopDeduction?: number;
  otherDeductions?: number;
  deductions?: number;
  status?: 'draft' | 'published' | string;
  companyName?: string;
  companySlug?: string;
}

export { formatInrAmount as formatInr };

export function computeSalaryBreakdown(
  basic: unknown,
  allowances: unknown,
  deductions: unknown,
) {
  const b = Math.max(0, toCents(basic as number | string));
  const a = Math.max(0, toCents(allowances as number | string));
  const d = Math.max(0, toCents(deductions as number | string));
  const gross = b + a;
  const net = gross - d;
  return {
    basic: fromCents(b),
    allowances: fromCents(a),
    deductions: fromCents(d),
    gross: fromCents(gross),
    net: fromCents(net),
  };
}

function formatJoiningDate(value?: string | null): string {
  if (!value || !String(value).trim()) return '';
  const raw = String(value).trim();
  const parsed = /^\d{4}-\d{2}-\d{2}/.test(raw)
    ? new Date(`${raw.slice(0, 10)}T00:00:00`)
    : new Date(raw);
  if (Number.isNaN(parsed.getTime())) return raw;
  return parsed.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function formatNetWordsPdf(amount: number): string {
  const baseWords = formatInrWords(amount).trim();
  return baseWords ? `(${baseWords})` : '';
}

export default function PayslipPreviewPaper({ data }: { data: PayslipPreviewData }) {
  const epf = fromCents(Math.max(0, toCents(data.epfDeduction)));
  const pt = fromCents(Math.max(0, toCents(data.ptDeduction)));
  const esic = fromCents(Math.max(0, toCents(data.esicDeduction)));
  const lwf = fromCents(Math.max(0, toCents(data.lwfDeduction)));
  const tds = fromCents(Math.max(0, toCents(data.tdsDeduction)));
  const lopDays = Number(data.lopDays ?? 0);
  const lop = fromCents(Math.max(0, toCents(data.lopDeduction)));
  const other = fromCents(Math.max(0, toCents(data.otherDeductions)));

  const itemizedSumCents =
    toCents(epf) +
    toCents(pt) +
    toCents(esic) +
    toCents(lwf) +
    toCents(tds) +
    toCents(lop) +
    toCents(other);

  const totalDeductionValue =
    itemizedSumCents > 0 ? fromCents(itemizedSumCents) : Number(data.deductions ?? 0);

  const { basic, allowances, deductions, gross, net } = computeSalaryBreakdown(
    data.basicSalary,
    data.allowances,
    totalDeductionValue,
  );

  const showBasic = data.hasBasicEntry ?? basic > 0;
  const showAllowances = data.hasAllowancesEntry ?? allowances > 0;
  const hasEarnings = showBasic || showAllowances;

  const extraDeductionLines: Array<{ label: string; amount: number }> = [];
  if (pt > 0) extraDeductionLines.push({ label: 'PROFESSIONAL TAX (PT)', amount: pt });
  if (esic > 0) extraDeductionLines.push({ label: 'ESIC', amount: esic });
  if (lwf > 0) extraDeductionLines.push({ label: 'LWF', amount: lwf });
  if (tds > 0) extraDeductionLines.push({ label: 'TDS', amount: tds });
  if (lop > 0) {
    extraDeductionLines.push({
      label: lopDays > 0 ? `LOP (${lopDays} day${lopDays === 1 ? '' : 's'})` : 'LOP',
      amount: lop,
    });
  }
  if (other > 0) extraDeductionLines.push({ label: 'OTHER DEDUCTIONS', amount: other });
  const itemizedKnown = epf + pt + esic + lwf + tds + lop + other;
  if (deductions > itemizedKnown + 0.01 && epf === 0) {
    extraDeductionLines.push({
      label: 'OTHER DEDUCTIONS',
      amount: fromCents(toCents(deductions) - toCents(itemizedKnown)),
    });
  }

  const hasDeductions = deductions > 0 || epf > 0 || extraDeductionLines.length > 0;
  const hasMonetaryFigures = hasEarnings || hasDeductions;

  const monthLabel = MONTHS[data.month] || '';
  const period =
    monthLabel && data.year
      ? `${monthLabel} ${data.year}`
      : monthLabel || (data.year ? String(data.year) : '');

  const legalCompanyName =
    data.companySlug === 'viyana' && data.companyName
      ? data.companyName
      : 'Worexa Technologies Private Limited';

  const effectiveWorkdaysText =
    data.effectiveWorkdays !== undefined &&
    data.effectiveWorkdays !== null &&
    String(data.effectiveWorkdays).trim() !== ''
      ? String(data.effectiveWorkdays)
      : '';
  const showLopValue =
    data.hasLopEntry !== undefined ? data.hasLopEntry : Boolean(data.employeeName || hasMonetaryFigures);
  const lopText = showLopValue
    ? Number.isInteger(lopDays)
      ? String(lopDays)
      : lopDays.toFixed(1)
    : '';

  const gratuityMonthly = showBasic ? Math.round((basic * 15) / 26 / 12) : 0;
  const gratuityAnnual = gratuityMonthly * 12;
  const employerEsi = esic > 0 ? Math.round(gross * 0.0325 * 100) / 100 : 0;

  return (
    <article className="hr-payslip-print-root">
      <div className="hr-payslip-paper">
        {/* Top Letterhead */}
        <header className="hr-payslip-header">
          <div className="hr-payslip-logo-col">
            <img src={LOGO_SRC} alt="Worexa Technologies" />
          </div>
          <div className="hr-payslip-company-col">
            <div className="hr-payslip-company-name">{legalCompanyName}</div>
            <div className="hr-payslip-company-addr">
              4th Floor, Gopalan Workspace, Gopalan Promenade Mall, 3rd Phase, Banashankari,
              <br />
              Bengaluru, Karnataka - 560085
            </div>
            <div className="hr-payslip-company-meta">GSTIN No: 29AAECW3454H1Z2</div>
            <div className="hr-payslip-company-meta">Contact No: + 91 9187233614</div>
            <h2 className="hr-payslip-period-heading">
              {period ? `Payslip for the month of ${period}` : 'Payslip'}
            </h2>
          </div>
        </header>

        {/* Main Statutory Bordered Box */}
        <section className="hr-payslip-main-box">
          {/* Employee Info 50/50 Split */}
          <div className="hr-payslip-info-grid">
            <div className="hr-payslip-info-col">
              <div className="hr-payslip-kv-row">
                <span className="hr-payslip-kv-label">Name:</span>
                <span className="hr-payslip-kv-value">{data.employeeName || ''}</span>
              </div>
              <div className="hr-payslip-kv-row">
                <span className="hr-payslip-kv-label">Joining Date:</span>
                <span className="hr-payslip-kv-value">{formatJoiningDate(data.joiningDate)}</span>
              </div>
              <div className="hr-payslip-kv-row">
                <span className="hr-payslip-kv-label">Designation:</span>
                <span className="hr-payslip-kv-value">{data.designation || ''}</span>
              </div>
              <div className="hr-payslip-kv-row">
                <span className="hr-payslip-kv-label">Department:</span>
                <span className="hr-payslip-kv-value">{data.department || ''}</span>
              </div>
              <div className="hr-payslip-kv-row">
                <span className="hr-payslip-kv-label">Location:</span>
                <span className="hr-payslip-kv-value">{data.branch || ''}</span>
              </div>
              <div className="hr-payslip-kv-row">
                <span className="hr-payslip-kv-label">EMP EFFECTIVE WORKDAYS:</span>
                <span className="hr-payslip-kv-value">{effectiveWorkdaysText}</span>
              </div>
              <div className="hr-payslip-kv-row">
                <span className="hr-payslip-kv-label">LOP:</span>
                <span className="hr-payslip-kv-value">{lopText}</span>
              </div>
            </div>

            <div className="hr-payslip-info-col">
              <div className="hr-payslip-kv-row">
                <span className="hr-payslip-kv-label">Employee No:</span>
                <span className="hr-payslip-kv-value">{data.employeeCode || ''}</span>
              </div>
              <div className="hr-payslip-kv-row">
                <span className="hr-payslip-kv-label">Bank Name:</span>
                <span className="hr-payslip-kv-value">{data.bankName || ''}</span>
              </div>
              <div className="hr-payslip-kv-row">
                <span className="hr-payslip-kv-label">Bank Account No:</span>
                <span className="hr-payslip-kv-value">{data.bankAccount || ''}</span>
              </div>
              <div className="hr-payslip-kv-row">
                <span className="hr-payslip-kv-label">PAN Number:</span>
                <span className="hr-payslip-kv-value">{data.panNumber || ''}</span>
              </div>
              <div className="hr-payslip-kv-row">
                <span className="hr-payslip-kv-label">PF No:</span>
                <span className="hr-payslip-kv-value">{data.pfNo || ''}</span>
              </div>
              <div className="hr-payslip-kv-row">
                <span className="hr-payslip-kv-label">PF UAN:</span>
                <span className="hr-payslip-kv-value">{data.pfUan || ''}</span>
              </div>
              <div className="hr-payslip-kv-row">
                <span className="hr-payslip-kv-label">ESI Number:</span>
                <span className="hr-payslip-kv-value">{data.esiNumber || ''}</span>
              </div>
            </div>
          </div>

          <div className="hr-payslip-spacer-band" aria-hidden="true" />

          {/* Earnings (Master / Actual) & Deductions (Actual) */}
          <div className="hr-payslip-ed-grid">
            <div className="hr-payslip-ed-col">
              <div className="hr-payslip-earn-hdr">
                <span>Earnings</span>
                <span className="num">Master</span>
                <span className="num">Actual</span>
              </div>
              <div className="hr-payslip-ed-body">
                <div className="hr-payslip-earn-row">
                  <span>BASIC</span>
                  <span className="num">{showBasic ? formatInrAmount(basic) : ''}</span>
                  <span className="num">{showBasic ? formatInrAmount(basic) : ''}</span>
                </div>
                <div className="hr-payslip-earn-row">
                  <span>HRA</span>
                  <span className="num">
                    {showAllowances ? formatInrAmount(allowances) : hasEarnings ? '0.00' : ''}
                  </span>
                  <span className="num">
                    {showAllowances ? formatInrAmount(allowances) : hasEarnings ? '0.00' : ''}
                  </span>
                </div>
              </div>
            </div>

            <div className="hr-payslip-ed-col">
              <div className="hr-payslip-ded-hdr">
                <span>Deductions</span>
                <span className="num">Actual</span>
              </div>
              <div className="hr-payslip-ed-body">
                <div className="hr-payslip-ded-row">
                  <span>PF</span>
                  <span className="num">
                    {epf > 0 ? formatInrAmount(epf) : hasMonetaryFigures ? '0.00' : ''}
                  </span>
                </div>
                {extraDeductionLines.map((line) => (
                  <div key={line.label} className="hr-payslip-ded-row">
                    <span>{line.label}</span>
                    <span className="num">{formatInrAmount(line.amount)}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="hr-payslip-totals-grid">
            <div className="hr-payslip-total-cell">
              <span>Total Earnings: INR.</span>
              <span className="num">{hasEarnings ? formatInrAmount(gross) : ''}</span>
            </div>
            <div className="hr-payslip-total-cell">
              <span>Total Deductions: INR.</span>
              <span className="num">
                {hasDeductions || hasEarnings ? formatInrAmount(deductions) : ''}
              </span>
            </div>
          </div>
        </section>

        {/* Unboxed Net Pay Section */}
        <section className="hr-payslip-net-block">
          <div className="hr-payslip-net-label">Net Pay for the month:</div>
          <div className="hr-payslip-net-line">
            <span className="hr-payslip-net-inr">
              {hasMonetaryFigures ? `INR ${formatInrAmount(net)}` : ''}
            </span>
            <span className="hr-payslip-net-words">
              {hasMonetaryFigures ? formatNetWordsPdf(net) : ''}
            </span>
          </div>
        </section>

        {/* Bottom Employer Provisions Box */}
        <section className="hr-payslip-provisions-box">
          <div className="hr-payslip-provisions-left">
            <div className="hr-payslip-prov-row">
              <span>Gratuity Provision Monthly :</span>
              <span className="num">{showBasic ? formatInrAmount(gratuityMonthly) : ''}</span>
            </div>
            <div className="hr-payslip-prov-row">
              <span>Gratuity Provision Annual :</span>
              <span className="num">{showBasic ? formatInrAmount(gratuityAnnual) : ''}</span>
            </div>
            <div className="hr-payslip-prov-row">
              <span>Health Insurance Dependent Monthly :</span>
              <span className="num">{hasMonetaryFigures ? '0.00' : ''}</span>
            </div>
            <div className="hr-payslip-prov-row">
              <span>Health Insurance Dependent Annual :</span>
              <span className="num">{hasMonetaryFigures ? '0.00' : ''}</span>
            </div>
            <div className="hr-payslip-prov-row">
              <span>Full Employer PF :</span>
              <span className="num">{hasMonetaryFigures ? formatInrAmount(epf) : ''}</span>
            </div>
            <div className="hr-payslip-prov-row">
              <span>Full Employer ESI :</span>
              <span className="num">{hasMonetaryFigures ? formatInrAmount(employerEsi) : ''}</span>
            </div>
          </div>
          <div className="hr-payslip-provisions-right" aria-hidden="true" />
        </section>

        <p className="hr-payslip-footer-note">
          This is a system generated payslip and does not require a signature
        </p>
      </div>
    </article>
  );
}
