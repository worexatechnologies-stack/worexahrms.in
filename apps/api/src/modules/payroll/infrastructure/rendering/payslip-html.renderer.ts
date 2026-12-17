import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { fromCents, numWordsInr, toCents } from '../../algorithms/salary.calculator';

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

const PRINT_SCRIPT =
  "document.getElementById('print-btn')?.addEventListener('click',function(){window.print();});";
const PRINT_SCRIPT_HASH = crypto.createHash('sha256').update(PRINT_SCRIPT).digest('base64');

function escapeHtml(str: string): string {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatPdfDate(val: Date | string | null | undefined): string {
  if (!val) return '';
  const d = val instanceof Date ? val : new Date(val);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(d);
}

function pickStr(obj: Record<string, any> | null | undefined, ...keys: string[]): string {
  if (!obj || typeof obj !== 'object') return '';
  for (const key of keys) {
    const val = obj[key];
    if (val !== undefined && val !== null && String(val).trim() !== '') {
      return String(val).trim();
    }
  }
  return '';
}

export interface PayslipRenderInput {
  payroll: {
    month: number;
    year: number;
    basicSalary: number | string;
    allowances: number | string;
    epfDeduction?: number | string;
    ptDeduction?: number | string;
    esicDeduction?: number | string;
    lwfDeduction?: number | string;
    tdsDeduction?: number | string;
    lopDays?: number | string;
    lopDeduction?: number | string;
    otherDeductions?: number | string;
    deductions: number | string;
    netSalary: number | string;
    status: string;
  };
  employee: {
    name: string;
    employeeCode: string;
    designation: string | null;
    department: string | null;
    joiningDate: Date | null;
    branch: string | null;
    employmentType: string | null;
    compensationDetails?: Record<string, any> | null;
    employmentDetails?: Record<string, any> | null;
    personalProfile?: Record<string, any> | null;
  };
  companyName: string;
  companySlug: string;
}

export function renderPayslipHtmlDocument(input: PayslipRenderInput): string {
  const { payroll, employee: emp, companyName, companySlug } = input;
  const basic = Number(payroll.basicSalary ?? 0);
  const allowances = Number(payroll.allowances ?? 0);
  const gross = fromCents(toCents(basic) + toCents(allowances));
  const epf = Number(payroll.epfDeduction ?? 0);
  const pt = Number(payroll.ptDeduction ?? 0);
  const esic = Number(payroll.esicDeduction ?? 0);
  const lwf = Number(payroll.lwfDeduction ?? 0);
  const tds = Number(payroll.tdsDeduction ?? 0);
  const lopDays = Number(payroll.lopDays ?? 0);
  const lop = Number(payroll.lopDeduction ?? 0);
  const other = Number(payroll.otherDeductions ?? 0);
  const deductions = Number(payroll.deductions ?? 0);
  const net = Number(payroll.netSalary ?? 0);
  const monthNum = Number(payroll.month ?? 0);
  const yearNum = Number(payroll.year ?? 0);
  const monthName = MONTHS[monthNum] || 'Unknown';
  const period = `${monthName} ${yearNum}`;

  const assetsDir =
    [
      path.resolve(process.cwd(), 'assets'),
      path.resolve(process.cwd(), 'apps/api/assets'),
      path.resolve(__dirname, '../../../../../assets'),
    ].find((dir) => fs.existsSync(dir)) || path.resolve(process.cwd(), 'assets');

  const logoPath = path.join(assetsDir, 'logo_payslip.png');
  const logoB64 = fs.existsSync(logoPath)
    ? `data:image/png;base64,${fs.readFileSync(logoPath).toString('base64')}`
    : '';

  const rupeeInt = Math.trunc(Math.max(0, net));
  const paise = Math.round((Math.max(0, net) - rupeeInt) * 100);
  const netWords =
    `${numWordsInr(rupeeInt).replace(/\b\w/g, (c) => c.toUpperCase())} Rupees` +
    (paise > 0 ? ` and ${numWordsInr(paise).replace(/\b\w/g, (c) => c.toUpperCase())} Paise` : '') +
    ' Only';

  const fmtInr = (n: number) =>
    n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  const comp = emp.compensationDetails || null;
  const empDet = emp.employmentDetails || null;

  const joiningDateStr = formatPdfDate(emp.joiningDate);
  const workLocation = pickStr(empDet, 'work_location', 'workLocation', 'location') || emp.branch || '';
  const totalCalendarDays =
    monthNum >= 1 && monthNum <= 12 && yearNum > 0
      ? new Date(Date.UTC(yearNum, monthNum, 0)).getUTCDate()
      : 30;
  const effectiveWorkdays = Math.max(0, totalCalendarDays - lopDays);
  const effectiveWorkdaysStr = Number.isInteger(effectiveWorkdays)
    ? String(effectiveWorkdays)
    : effectiveWorkdays.toFixed(1);
  const lopDaysStr = Number.isInteger(lopDays) ? String(lopDays) : lopDays.toFixed(1);

  const bankName = pickStr(comp, 'bank_name', 'bankName');
  const bankAccount = pickStr(comp, 'bank_account', 'bankAccount', 'account_number', 'accountNumber');
  const panNumber = pickStr(comp, 'pan_number', 'panNumber', 'pan');
  const pfNo = pickStr(comp, 'pf_no', 'pf_number', 'pfNo', 'pfNumber');
  const pfUan = pickStr(comp, 'uan', 'pf_uan', 'pfUan');
  const esiNumber = pickStr(comp, 'esi_number', 'esic_number', 'esiNumber', 'esicNumber');

  const deductionLines: Array<{ label: string; amount: number }> = [
    { label: 'PF', amount: epf },
  ];
  if (pt > 0) deductionLines.push({ label: 'PROFESSIONAL TAX (PT)', amount: pt });
  if (esic > 0) deductionLines.push({ label: 'ESIC', amount: esic });
  if (lwf > 0) deductionLines.push({ label: 'LWF', amount: lwf });
  if (tds > 0) deductionLines.push({ label: 'TDS', amount: tds });
  if (lop > 0) {
    deductionLines.push({
      label: lopDays > 0 ? `LOP (${lopDays} day${lopDays === 1 ? '' : 's'})` : 'LOP',
      amount: lop,
    });
  }
  if (other > 0) deductionLines.push({ label: 'OTHER DEDUCTIONS', amount: other });
  const itemizedKnown = epf + pt + esic + lwf + tds + lop + other;
  if (deductions > itemizedKnown + 0.01 && epf === 0) {
    deductionLines.push({
      label: 'OTHER DEDUCTIONS',
      amount: fromCents(toCents(deductions) - toCents(itemizedKnown)),
    });
  }

  const deductionsRowsHtml = deductionLines
    .map(
      (line) =>
        `<div class="slip-ded-row"><span>${escapeHtml(line.label)}</span><span class="num">${fmtInr(line.amount)}</span></div>`,
    )
    .join('');

  const gratuityMonthly = Math.round((basic * 15) / 26 / 12);
  const gratuityAnnual = gratuityMonthly * 12;
  const employerEsi = esic > 0 ? Math.round(gross * 0.0325 * 100) / 100 : 0;

  const legalCompanyName =
    companySlug === 'viyana' ? companyName : 'Worexa Technologies Private Limited';

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'sha256-${PRINT_SCRIPT_HASH}'; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src data:; base-uri 'none'; form-action 'none';">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Payslip — ${escapeHtml(emp.name)} — ${escapeHtml(period)}</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet">
<style>
  *,*::before,*::after{box-sizing:border-box;margin:0;padding:0}
  body{font-family:'Inter',Arial,Helvetica,sans-serif;background:#f1f5f9;color:#111827;line-height:1.42;display:flex;flex-direction:column;align-items:center;padding:28px 16px 56px;min-height:100vh;}
  .toolbar{width:100%;max-width:860px;display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:18px;background:#fff;border:1px solid #e2e8f0;border-radius:10px;padding:12px 18px;box-shadow:0 1px 3px rgba(0,0,0,.06);}
  .toolbar-title{display:flex;align-items:center;gap:8px;font-size:14px;font-weight:600;color:#0f172a;}
  .btn-print{display:inline-flex;align-items:center;gap:6px;padding:8px 18px;background:#111827;color:#fff;border:none;border-radius:7px;font-size:13px;font-weight:600;cursor:pointer;}
  .slip-viewport{width:100%;max-width:860px;background:#fff;box-shadow:0 14px 40px rgba(15,23,42,.1),0 1px 3px rgba(15,23,42,.06);}
  .slip-doc{padding:36px 40px 32px;font-size:11.5px;color:#111827;}
  .slip-header{display:flex;align-items:flex-start;gap:20px;margin-bottom:16px;}
  .slip-logo-col{width:185px;padding-top:6px;flex-shrink:0;display:flex;align-items:flex-start;justify-content:flex-start;}
  .slip-logo{width:178px;height:auto;object-fit:contain;display:block;}
  .slip-company-col{flex:1;text-align:center;}
  .slip-company-name{font-size:14.5px;font-weight:700;color:#111827;line-height:1.35;}
  .slip-company-addr{font-size:11.5px;font-weight:400;color:#111827;margin-top:2px;line-height:1.4;}
  .slip-company-meta{font-size:11.5px;font-weight:400;color:#111827;margin-top:2px;}
  .slip-period-heading{font-size:14px;font-weight:700;color:#111827;margin-top:10px;}
  .slip-main-box{border:1.5px solid #111827;width:100%;}
  .slip-info-grid{display:grid;grid-template-columns:1fr 1fr;}
  .slip-info-col{padding:8px 12px;}
  .slip-info-col:first-child{border-right:1px solid #111827;}
  .slip-kv-row{display:grid;grid-template-columns:minmax(145px,52%) 1fr;gap:8px;padding:2.5px 0;font-size:11px;line-height:1.4;align-items:baseline;}
  .slip-kv-label{color:#111827;font-weight:400;}
  .slip-kv-value{color:#111827;font-weight:400;word-break:break-word;}
  .slip-spacer-band{height:16px;border-top:1px solid #111827;border-bottom:1px solid #111827;}
  .slip-ed-grid{display:grid;grid-template-columns:1fr 1fr;}
  .slip-ed-col{display:flex;flex-direction:column;}
  .slip-ed-col:first-child{border-right:1px solid #111827;}
  .slip-earn-hdr,.slip-earn-row{display:grid;grid-template-columns:minmax(0,1.45fr) 86px 86px;gap:8px;align-items:baseline;}
  .slip-ded-hdr,.slip-ded-row{display:grid;grid-template-columns:minmax(0,1fr) 92px;gap:8px;align-items:baseline;}
  .slip-earn-hdr,.slip-ded-hdr{padding:6px 12px;border-bottom:1px solid #111827;font-size:11px;font-weight:700;}
  .slip-ed-body{padding:6px 12px;min-height:84px;}
  .slip-earn-row,.slip-ded-row{padding:3.5px 0;font-size:11px;font-weight:400;}
  .slip-totals-grid{display:grid;grid-template-columns:1fr 1fr;border-top:1px solid #111827;}
  .slip-total-cell{display:flex;justify-content:space-between;align-items:baseline;gap:8px;padding:7px 12px;font-size:11px;font-weight:700;}
  .slip-total-cell:first-child{border-right:1px solid #111827;}
  .num{text-align:right;font-variant-numeric:tabular-nums;}
  .slip-net-block{padding:10px 4px 12px;}
  .slip-net-label{font-size:11px;font-weight:400;color:#111827;margin-bottom:4px;}
  .slip-net-line{font-size:11.5px;color:#111827;display:flex;flex-wrap:wrap;align-items:baseline;gap:14px;}
  .slip-net-inr{font-weight:700;font-variant-numeric:tabular-nums;}
  .slip-net-words{font-weight:400;}
  .slip-provisions-box{border:1.5px solid #111827;display:grid;grid-template-columns:1fr 1fr;width:100%;}
  .slip-provisions-left{border-right:1px solid #111827;padding:8px 12px;}
  .slip-provisions-right{padding:8px 12px;}
  .slip-prov-row{display:flex;justify-content:space-between;align-items:baseline;gap:8px;padding:3px 0;font-size:11px;}
  .slip-footer-note{margin-top:12px;text-align:center;font-size:11px;color:#111827;}
  @media print{
    @page{size:A4 portrait;margin:8mm;}
    html,body{background:#fff!important;padding:0!important;margin:0!important;height:auto!important;min-height:0!important;}
    .toolbar{display:none!important;}
    .slip-viewport{box-shadow:none!important;max-width:none!important;width:100%!important;break-inside:avoid;page-break-inside:avoid;}
    .slip-doc{padding:4mm 6mm!important;break-inside:avoid;page-break-inside:avoid;}
    .slip-header{margin-bottom:10px!important;}
    .slip-kv-row{padding:2px 0!important;font-size:10px!important;}
    .slip-ed-body{min-height:60px!important;}
    .slip-earn-row,.slip-ded-row,.slip-prov-row{padding:2px 0!important;font-size:10px!important;}
    .slip-net-block{padding:7px 4px 8px!important;}
    .slip-footer-note{margin-top:8px!important;}
  }
</style>
</head>
<body>
<div class="toolbar">
  <div class="toolbar-title">
    Payslip — ${escapeHtml(period)} — ${escapeHtml(emp.name)}
    ${payroll.status === 'draft' ? '<span style="background:#fef3c7;color:#92400e;border:1px solid #fde68a;font-size:11px;font-weight:700;padding:2px 8px;border-radius:6px;">DRAFT PREVIEW</span>' : ''}
  </div>
  <button class="btn-print" id="print-btn">Print / Save PDF</button>
</div>
<div class="slip-viewport"><div class="slip-doc">
  <header class="slip-header">
    <div class="slip-logo-col">${logoB64 ? `<img src="${logoB64}" alt="Worexa Technologies" class="slip-logo">` : ''}</div>
    <div class="slip-company-col">
      <div class="slip-company-name">${escapeHtml(legalCompanyName)}</div>
      <div class="slip-company-addr">4th Floor, Gopalan Workspace, Gopalan Promenade Mall, 3rd Phase, Banashankari,<br>Bengaluru, Karnataka - 560085</div>
      <div class="slip-company-meta">GSTIN No: 29AAECW3454H1Z2</div>
      <div class="slip-company-meta">Contact No: + 91 9187233614</div>
      <div class="slip-period-heading">Payslip for the month of ${escapeHtml(period)}</div>
    </div>
  </header>

  <section class="slip-main-box">
    <div class="slip-info-grid">
      <div class="slip-info-col">
        <div class="slip-kv-row"><span class="slip-kv-label">Name:</span><span class="slip-kv-value">${escapeHtml(emp.name)}</span></div>
        <div class="slip-kv-row"><span class="slip-kv-label">Joining Date:</span><span class="slip-kv-value">${escapeHtml(joiningDateStr)}</span></div>
        <div class="slip-kv-row"><span class="slip-kv-label">Designation:</span><span class="slip-kv-value">${escapeHtml(emp.designation || '')}</span></div>
        <div class="slip-kv-row"><span class="slip-kv-label">Department:</span><span class="slip-kv-value">${escapeHtml(emp.department || '')}</span></div>
        <div class="slip-kv-row"><span class="slip-kv-label">Location:</span><span class="slip-kv-value">${escapeHtml(workLocation)}</span></div>
        <div class="slip-kv-row"><span class="slip-kv-label">EMP EFFECTIVE WORKDAYS:</span><span class="slip-kv-value">${escapeHtml(effectiveWorkdaysStr)}</span></div>
        <div class="slip-kv-row"><span class="slip-kv-label">LOP:</span><span class="slip-kv-value">${escapeHtml(lopDaysStr)}</span></div>
      </div>
      <div class="slip-info-col">
        <div class="slip-kv-row"><span class="slip-kv-label">Employee No:</span><span class="slip-kv-value">${escapeHtml(emp.employeeCode || '')}</span></div>
        <div class="slip-kv-row"><span class="slip-kv-label">Bank Name:</span><span class="slip-kv-value">${escapeHtml(bankName)}</span></div>
        <div class="slip-kv-row"><span class="slip-kv-label">Bank Account No:</span><span class="slip-kv-value">${escapeHtml(bankAccount)}</span></div>
        <div class="slip-kv-row"><span class="slip-kv-label">PAN Number:</span><span class="slip-kv-value">${escapeHtml(panNumber)}</span></div>
        <div class="slip-kv-row"><span class="slip-kv-label">PF No:</span><span class="slip-kv-value">${escapeHtml(pfNo)}</span></div>
        <div class="slip-kv-row"><span class="slip-kv-label">PF UAN:</span><span class="slip-kv-value">${escapeHtml(pfUan)}</span></div>
        <div class="slip-kv-row"><span class="slip-kv-label">ESI Number:</span><span class="slip-kv-value">${escapeHtml(esiNumber)}</span></div>
      </div>
    </div>

    <div class="slip-spacer-band"></div>

    <div class="slip-ed-grid">
      <div class="slip-ed-col">
        <div class="slip-earn-hdr"><span>Earnings</span><span class="num">Master</span><span class="num">Actual</span></div>
        <div class="slip-ed-body">
          <div class="slip-earn-row"><span>BASIC</span><span class="num">${fmtInr(basic)}</span><span class="num">${fmtInr(basic)}</span></div>
          <div class="slip-earn-row"><span>HRA</span><span class="num">${fmtInr(allowances)}</span><span class="num">${fmtInr(allowances)}</span></div>
        </div>
      </div>
      <div class="slip-ed-col">
        <div class="slip-ded-hdr"><span>Deductions</span><span class="num">Actual</span></div>
        <div class="slip-ed-body">
          ${deductionsRowsHtml}
        </div>
      </div>
    </div>

    <div class="slip-totals-grid">
      <div class="slip-total-cell"><span>Total Earnings: INR.</span><span class="num">${fmtInr(gross)}</span></div>
      <div class="slip-total-cell"><span>Total Deductions: INR.</span><span class="num">${fmtInr(deductions)}</span></div>
    </div>
  </section>

  <section class="slip-net-block">
    <div class="slip-net-label">Net Pay for the month:</div>
    <div class="slip-net-line">
      <span class="slip-net-inr">INR ${fmtInr(net)}</span>
      <span class="slip-net-words">(${escapeHtml(netWords)})</span>
    </div>
  </section>

  <section class="slip-provisions-box">
    <div class="slip-provisions-left">
      <div class="slip-prov-row"><span>Gratuity Provision Monthly :</span><span class="num">${fmtInr(gratuityMonthly)}</span></div>
      <div class="slip-prov-row"><span>Gratuity Provision Annual :</span><span class="num">${fmtInr(gratuityAnnual)}</span></div>
      <div class="slip-prov-row"><span>Health Insurance Dependent Monthly :</span><span class="num">0.00</span></div>
      <div class="slip-prov-row"><span>Health Insurance Dependent Annual :</span><span class="num">0.00</span></div>
      <div class="slip-prov-row"><span>Full Employer PF :</span><span class="num">${fmtInr(epf)}</span></div>
      <div class="slip-prov-row"><span>Full Employer ESI :</span><span class="num">${fmtInr(employerEsi)}</span></div>
    </div>
    <div class="slip-provisions-right"></div>
  </section>

  <p class="slip-footer-note">This is a system generated payslip and does not require a signature</p>
</div></div>
<script>${PRINT_SCRIPT}</script>
</body>
</html>`;
}
