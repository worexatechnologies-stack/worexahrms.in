import ExcelJS from 'exceljs';
import { sanitizeSpreadsheetCell } from '@hrms/shared-utils';

/**
 * Attendance status codes rendered inside the Monthly Employee Attendance matrix:
 * - P  : Present
 * - H  : Half Day
 * - A  : Absent
 * - SL : Sick Leave
 * - L  : Paid / Casual / Vacation Leave
 * - PH : Public Holiday
 */
export type MonthlyAttendanceCode = 'P' | 'H' | 'A' | 'SL' | 'L' | 'PH' | '';

export interface MonthlyAttendanceDayHeader {
  date: string; // YYYY-MM-DD
  dayLabel: string; // '01'..'31'
  weekdayLabel: string; // 'Mon'..'Sun'
  isSunday?: boolean;
}

export interface MonthlyAttendanceEmployeeRow {
  employeeCode: string;
  employeeName: string;
  title: string;
  department: string;
  /** Length must match `days.length`, in chronological order. */
  codes: MonthlyAttendanceCode[];
}

export interface MonthlyAttendanceMatrixWorkbookInput {
  monthName: string; // e.g. 'December'
  year: number; // e.g. 2026
  startDateLabel: string; // e.g. '1-Dec'
  endDateLabel: string; // e.g. '31-Dec'
  days: MonthlyAttendanceDayHeader[];
  employees: MonthlyAttendanceEmployeeRow[];
  totalWorkingDays: number;
}

const FONT_FAMILY = 'Calibri';

const STATUS_STYLE_MAP: Record<
  Exclude<MonthlyAttendanceCode, ''>,
  { bg: string; legendBg: string; fg: string }
> = {
  P: { bg: 'FF22C55E', legendBg: 'FF16A34A', fg: 'FFFFFFFF' },
  H: { bg: 'FFF9C99E', legendBg: 'FFF4B07A', fg: 'FF0F172A' },
  A: { bg: 'FFB91C1C', legendBg: 'FF991B1B', fg: 'FFFFFFFF' },
  SL: { bg: 'FFFEF0BD', legendBg: 'FFFCE38A', fg: 'FF0F172A' },
  L: { bg: 'FFE5DFF2', legendBg: 'FFCFC5E8', fg: 'FF0F172A' },
  PH: { bg: 'FFD1E3AF', legendBg: 'FFB9D489', fg: 'FF0F172A' },
};

const PRESENT_COL_HEADER_FILL = 'FFDCFCE7';
const PRESENT_COL_BODY_EVEN_FILL = 'FFECFDF5';
const PRESENT_COL_BODY_ODD_FILL = 'FFDCFCE7';
const PRESENT_COL_TEXT = 'FF166534';

const THIN_BORDER_COLOR = 'FFD4D4D8';
const HEADER_BORDER_COLOR = 'FFC4C4CC';
const METADATA_FILL = 'FFF2F2F2';
const HEADER_FILL = 'FFF8FAFC';
const ZEBRA_ALT_FILL = 'FFF9FAFB';
const FOOTER_LABEL_FILL = 'FFD9D9D9';
const FOOTER_BOX_FILL = 'FFF2F2F2';

const thinGridBorder = (color = THIN_BORDER_COLOR): Partial<ExcelJS.Borders> => ({
  top: { style: 'thin', color: { argb: color } },
  left: { style: 'thin', color: { argb: color } },
  bottom: { style: 'thin', color: { argb: color } },
  right: { style: 'thin', color: { argb: color } },
});

/** Apply identical border around every cell in a horizontal merged pill so borders render cleanly in Excel/LibreOffice. */
function styleMergedHorizontalRange(
  ws: ExcelJS.Worksheet,
  row: number,
  startCol: number,
  endCol: number,
  border: Partial<ExcelJS.Borders>,
  fill?: ExcelJS.Fill,
) {
  for (let c = startCol; c <= endCol; c++) {
    const cell = ws.getCell(row, c);
    cell.border = {
      top: border.top,
      bottom: border.bottom,
      left: c === startCol ? border.left : undefined,
      right: c === endCol ? border.right : undefined,
    };
    if (fill) {
      cell.fill = fill;
    }
  }
}

/** Convert 1-based column index to Excel column letters (e.g. 1 -> A, 27 -> AA, 37 -> AK). */
function colNumberToLetters(col: number): string {
  let n = col;
  let letters = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    letters = String.fromCharCode(65 + rem) + letters;
    n = Math.floor((n - 1) / 26);
  }
  return letters;
}

/**
 * Build the Monthly Employee Attendance matrix workbook matching the executive template:
 * - Centered title: MONTHLY EMPLOYEE ATTENDANCE
 * - 4 balanced summary pills: Month | Year | Start Date | End Date
 * - 6 two-part color legend pills: Present (P), Half Day (H), Absent (A),
 *   Sick Leave (SL), Paid Leave (L), Public Holiday (PH)
 * - Two-row merged table header (ID, Employee Name, Title, Department, 01..N / Mon..Sun,
 *   Total Present Days, Signature)
 * - Zebra-striped employee rows with color-coded day cells and live
 *   `COUNTIF(...,"P")+0.5*COUNTIF(...,"H")` formula
 * - Bottom footer: Manager's Signature box (left) and Total No. of Working Days (right)
 */
export async function buildMonthlyAttendanceMatrixWorkbookBuffer(
  input: MonthlyAttendanceMatrixWorkbookInput,
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Worexa HRMS';
  wb.created = new Date();

  const ws = wb.addWorksheet('Monthly Attendance', {
    views: [{ state: 'frozen', xSplit: 4, ySplit: 10, showGridLines: true }],
    pageSetup: {
      orientation: 'landscape',
      paperSize: 9, // A4
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      margins: {
        left: 0.3,
        right: 0.3,
        top: 0.35,
        bottom: 0.35,
        header: 0.15,
        footer: 0.15,
      },
    },
  });

  const dayCount = Math.max(input.days.length, 28);
  const firstDayCol = 5;
  const lastDayCol = 4 + input.days.length;
  const totalPresentCol = lastDayCol + 1;
  const signatureCol = lastDayCol + 2;
  const totalCols = signatureCol;

  // ── Column widths (carefully balanced to prevent wrapping/clipping) ──────────
  ws.getColumn(1).width = 11; // ID
  ws.getColumn(2).width = 25; // Employee Name
  ws.getColumn(3).width = 20; // Title
  ws.getColumn(4).width = 18; // Department
  for (let c = firstDayCol; c <= lastDayCol; c++) {
    ws.getColumn(c).width = 5.0;
  }
  ws.getColumn(totalPresentCol).width = 13; // Total Present Days
  ws.getColumn(signatureCol).width = 16; // Signature

  // ── Row 1: Top breathing room ────────────────────────────────────────────────
  ws.getRow(1).height = 10;

  // ── Row 2: Title ─────────────────────────────────────────────────────────────
  ws.mergeCells(2, 1, 2, totalCols);
  const titleCell = ws.getCell(2, 1);
  titleCell.value = 'MONTHLY EMPLOYEE ATTENDANCE';
  titleCell.font = {
    name: FONT_FAMILY,
    size: 16,
    bold: true,
    color: { argb: 'FF0F172A' },
  };
  titleCell.alignment = { horizontal: 'center', vertical: 'middle' };
  ws.getRow(2).height = 30;

  ws.getRow(3).height = 10;

  // ── Rows 4–5: Evenly spaced Metadata pills (Month, Year, Start Date, End Date)
  ws.getRow(4).height = 18;
  ws.getRow(5).height = 22;

  const yearStart = 8;
  const yearEnd = 12;
  const startCenter = Math.round((yearEnd + totalPresentCol - 1) / 2);
  const startStart = startCenter - 2;
  const startEnd = startCenter + 2;

  const metaBoxes: Array<{
    startCol: number;
    endCol: number;
    label: string;
    value: string | number;
  }> = [
    { startCol: 1, endCol: 2, label: 'Month', value: sanitizeSpreadsheetCell(input.monthName) },
    { startCol: yearStart, endCol: yearEnd, label: 'Year', value: input.year },
    {
      startCol: startStart,
      endCol: startEnd,
      label: 'Start Date',
      value: sanitizeSpreadsheetCell(input.startDateLabel),
    },
    {
      startCol: totalPresentCol,
      endCol: signatureCol,
      label: 'End Date',
      value: sanitizeSpreadsheetCell(input.endDateLabel),
    },
  ];

  const metaBorder = thinGridBorder('FFE5E7EB');
  const metaFill: ExcelJS.Fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: METADATA_FILL } };

  for (const box of metaBoxes) {
    ws.mergeCells(4, box.startCol, 4, box.endCol);
    const lbl = ws.getCell(4, box.startCol);
    lbl.value = box.label;
    lbl.font = { name: FONT_FAMILY, size: 9.5, bold: true, color: { argb: 'FF0F172A' } };
    lbl.alignment = { horizontal: 'center', vertical: 'middle' };

    ws.mergeCells(5, box.startCol, 5, box.endCol);
    styleMergedHorizontalRange(ws, 5, box.startCol, box.endCol, metaBorder, metaFill);
    const val = ws.getCell(5, box.startCol);
    val.value = box.value;
    val.font = { name: FONT_FAMILY, size: 9.5, bold: false, color: { argb: 'FF1E293B' } };
    val.alignment = { horizontal: 'center', vertical: 'middle' };
  }

  ws.getRow(6).height = 10;

  // ── Row 7: 6-Item Color Legend ───────────────────────────────────────────────
  ws.getRow(7).height = 22;

  const useWideSpacing = dayCount >= 30;
  const legendItems: Array<{
    code: Exclude<MonthlyAttendanceCode, ''>;
    label: string;
    labelStart: number;
    labelEnd: number;
    codeStart: number;
    codeEnd: number;
  }> = useWideSpacing
    ? [
        { code: 'P', label: 'Present', labelStart: 1, labelEnd: 2, codeStart: 3, codeEnd: 3 },
        { code: 'H', label: 'Half Day', labelStart: 5, labelEnd: 8, codeStart: 9, codeEnd: 10 },
        { code: 'A', label: 'Absent', labelStart: 12, labelEnd: 15, codeStart: 16, codeEnd: 17 },
        { code: 'SL', label: 'Sick Leave', labelStart: 19, labelEnd: 22, codeStart: 23, codeEnd: 24 },
        { code: 'L', label: 'Paid Leave', labelStart: 26, labelEnd: 29, codeStart: 30, codeEnd: 31 },
        {
          code: 'PH',
          label: 'Public Holiday',
          labelStart: 33,
          labelEnd: totalCols - 1,
          codeStart: totalCols,
          codeEnd: totalCols,
        },
      ]
    : [
        { code: 'P', label: 'Present', labelStart: 1, labelEnd: 2, codeStart: 3, codeEnd: 3 },
        { code: 'H', label: 'Half Day', labelStart: 5, labelEnd: 7, codeStart: 8, codeEnd: 9 },
        { code: 'A', label: 'Absent', labelStart: 11, labelEnd: 13, codeStart: 14, codeEnd: 15 },
        { code: 'SL', label: 'Sick Leave', labelStart: 17, labelEnd: 19, codeStart: 20, codeEnd: 21 },
        { code: 'L', label: 'Paid Leave', labelStart: 23, labelEnd: 25, codeStart: 26, codeEnd: 27 },
        {
          code: 'PH',
          label: 'Public Holiday',
          labelStart: totalCols - 4,
          labelEnd: totalCols - 1,
          codeStart: totalCols,
          codeEnd: totalCols,
        },
      ];

  for (const item of legendItems) {
    const style = STATUS_STYLE_MAP[item.code];
    if (item.labelEnd > item.labelStart) {
      ws.mergeCells(7, item.labelStart, 7, item.labelEnd);
    }
    if (item.codeEnd > item.codeStart) {
      ws.mergeCells(7, item.codeStart, 7, item.codeEnd);
    }

    const labelFill: ExcelJS.Fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: style.legendBg } };
    const codeFill: ExcelJS.Fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: style.bg } };

    styleMergedHorizontalRange(ws, 7, item.labelStart, item.labelEnd, {}, labelFill);
    const labelCell = ws.getCell(7, item.labelStart);
    labelCell.value = item.label;
    labelCell.font = { name: FONT_FAMILY, size: 9, bold: true, color: { argb: style.fg } };
    labelCell.alignment = { horizontal: 'center', vertical: 'middle' };

    styleMergedHorizontalRange(ws, 7, item.codeStart, item.codeEnd, {}, codeFill);
    const codeCell = ws.getCell(7, item.codeStart);
    codeCell.value = item.code;
    codeCell.font = { name: FONT_FAMILY, size: 9, bold: true, color: { argb: style.fg } };
    codeCell.alignment = { horizontal: 'center', vertical: 'middle' };
  }

  ws.getRow(8).height = 10;

  // ── Rows 9–10: Main Matrix Table Header ──────────────────────────────────────
  ws.getRow(9).height = 22;
  ws.getRow(10).height = 22;

  const fixedHeaders: Array<{ col: number; label: string; wrap?: boolean }> = [
    { col: 1, label: 'ID' },
    { col: 2, label: 'Employee Name' },
    { col: 3, label: 'Title' },
    { col: 4, label: 'Department' },
    { col: totalPresentCol, label: 'Total\nPresent\nDays', wrap: true },
    { col: signatureCol, label: 'Signature' },
  ];

  const headerBorder = thinGridBorder(HEADER_BORDER_COLOR);
  const headerFill: ExcelJS.Fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: HEADER_FILL } };

  for (const h of fixedHeaders) {
    ws.mergeCells(9, h.col, 10, h.col);
    const cell = ws.getCell(9, h.col);
    const isTotalPresent = h.col === totalPresentCol;
    cell.value = h.label;
    cell.font = {
      name: FONT_FAMILY,
      size: 9.5,
      bold: true,
      color: { argb: isTotalPresent ? PRESENT_COL_TEXT : 'FF0F172A' },
    };
    cell.alignment = {
      horizontal: 'center',
      vertical: 'middle',
      wrapText: Boolean(h.wrap),
    };
    cell.fill = isTotalPresent
      ? { type: 'pattern', pattern: 'solid', fgColor: { argb: PRESENT_COL_HEADER_FILL } }
      : headerFill;
    ws.getCell(9, h.col).border = headerBorder;
    ws.getCell(10, h.col).border = headerBorder;
  }

  input.days.forEach((d, idx) => {
    const col = firstDayCol + idx;
    const topCell = ws.getCell(9, col);
    topCell.value = d.dayLabel;
    topCell.font = { name: FONT_FAMILY, size: 9, bold: true, color: { argb: 'FF0F172A' } };
    topCell.alignment = { horizontal: 'center', vertical: 'middle' };
    topCell.fill = headerFill;
    topCell.border = headerBorder;

    const botCell = ws.getCell(10, col);
    botCell.value = d.weekdayLabel;
    botCell.font = { name: FONT_FAMILY, size: 8.5, bold: true, color: { argb: 'FF334155' } };
    botCell.alignment = { horizontal: 'center', vertical: 'middle' };
    botCell.fill = headerFill;
    botCell.border = headerBorder;
  });

  // ── Rows 11+: Employee Rows ──────────────────────────────────────────────────
  const startBodyRow = 11;
  const firstDayColLetter = colNumberToLetters(firstDayCol);
  const lastDayColLetter = colNumberToLetters(lastDayCol);

  input.employees.forEach((emp, idx) => {
    const r = startBodyRow + idx;
    const rowObj = ws.getRow(r);
    rowObj.height = 20;

    const zebraFill: ExcelJS.Fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: idx % 2 === 1 ? ZEBRA_ALT_FILL : 'FFFFFFFF' },
    };

    const idCell = rowObj.getCell(1);
    idCell.value = sanitizeSpreadsheetCell(emp.employeeCode);
    idCell.font = { name: FONT_FAMILY, size: 9, color: { argb: 'FF1E293B' } };
    idCell.alignment = { horizontal: 'center', vertical: 'middle' };
    idCell.fill = zebraFill;
    idCell.border = thinGridBorder();

    const nameCell = rowObj.getCell(2);
    nameCell.value = sanitizeSpreadsheetCell(emp.employeeName);
    nameCell.font = { name: FONT_FAMILY, size: 9, color: { argb: 'FF0F172A' } };
    nameCell.alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };
    nameCell.fill = zebraFill;
    nameCell.border = thinGridBorder();

    const titleCell = rowObj.getCell(3);
    titleCell.value = sanitizeSpreadsheetCell(emp.title || '—');
    titleCell.font = { name: FONT_FAMILY, size: 9, color: { argb: 'FF334155' } };
    titleCell.alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };
    titleCell.fill = zebraFill;
    titleCell.border = thinGridBorder();

    const deptCell = rowObj.getCell(4);
    deptCell.value = sanitizeSpreadsheetCell(emp.department || '—');
    deptCell.font = { name: FONT_FAMILY, size: 9, color: { argb: 'FF334155' } };
    deptCell.alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };
    deptCell.fill = zebraFill;
    deptCell.border = thinGridBorder();

    let presentEquivalent = 0;
    for (let dIdx = 0; dIdx < input.days.length; dIdx++) {
      const code = emp.codes[dIdx] ?? '';
      if (code === 'P') presentEquivalent += 1;
      else if (code === 'H') presentEquivalent += 0.5;

      const dayCell = rowObj.getCell(firstDayCol + dIdx);
      dayCell.value = code || null;
      dayCell.alignment = { horizontal: 'center', vertical: 'middle' };
      dayCell.border = thinGridBorder();

      if (code && STATUS_STYLE_MAP[code]) {
        const st = STATUS_STYLE_MAP[code];
        dayCell.font = { name: FONT_FAMILY, size: 8.5, bold: true, color: { argb: st.fg } };
        dayCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: st.bg } };
      } else {
        dayCell.font = { name: FONT_FAMILY, size: 8.5, color: { argb: 'FF94A3B8' } };
        dayCell.fill = zebraFill;
      }
    }

    const totalCell = rowObj.getCell(totalPresentCol);
    totalCell.value = {
      formula: `COUNTIF(${firstDayColLetter}${r}:${lastDayColLetter}${r},"P")+0.5*COUNTIF(${firstDayColLetter}${r}:${lastDayColLetter}${r},"H")`,
      result: presentEquivalent,
    };
    totalCell.font = { name: FONT_FAMILY, size: 9, bold: true, color: { argb: PRESENT_COL_TEXT } };
    totalCell.alignment = { horizontal: 'center', vertical: 'middle' };
    totalCell.numFmt = 'General';
    totalCell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: idx % 2 === 1 ? PRESENT_COL_BODY_ODD_FILL : PRESENT_COL_BODY_EVEN_FILL },
    };
    totalCell.border = thinGridBorder();

    const sigCell = rowObj.getCell(signatureCol);
    sigCell.value = null;
    sigCell.fill = zebraFill;
    sigCell.border = thinGridBorder();
  });

  // ── Footer Row: Manager's Signature (left) & Total No. of Working Days (right)
  const spacerRow = startBodyRow + input.employees.length;
  ws.getRow(spacerRow).height = 12;

  const footerRow = spacerRow + 1;
  ws.getRow(footerRow).height = 24;

  const footerLblFill: ExcelJS.Fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: FOOTER_LABEL_FILL },
  };
  const footerBoxFill: ExcelJS.Fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: FOOTER_BOX_FILL },
  };
  const footerLblBorder = thinGridBorder(HEADER_BORDER_COLOR);

  // Left: Manager's Signature (cols 1..2 label, cols 3..4 signature box)
  ws.mergeCells(footerRow, 1, footerRow, 2);
  styleMergedHorizontalRange(ws, footerRow, 1, 2, footerLblBorder, footerLblFill);
  const mgrLbl = ws.getCell(footerRow, 1);
  mgrLbl.value = "Manager's Signature";
  mgrLbl.font = { name: FONT_FAMILY, size: 9.5, bold: true, color: { argb: 'FF0F172A' } };
  mgrLbl.alignment = { horizontal: 'center', vertical: 'middle' };

  ws.mergeCells(footerRow, 3, footerRow, 4);
  styleMergedHorizontalRange(ws, footerRow, 3, 4, metaBorder, footerBoxFill);
  const mgrBox = ws.getCell(footerRow, 3);
  mgrBox.value = '';

  // Right: Total No. of Working Days (label across 6 cols, value across Total Present + Signature cols)
  const workValStart = totalPresentCol;
  const workValEnd = signatureCol;
  const workLblStart = Math.max(firstDayCol, workValStart - 6);
  const workLblEnd = workValStart - 1;

  ws.mergeCells(footerRow, workLblStart, footerRow, workLblEnd);
  styleMergedHorizontalRange(
    ws,
    footerRow,
    workLblStart,
    workLblEnd,
    footerLblBorder,
    footerLblFill,
  );
  const workLbl = ws.getCell(footerRow, workLblStart);
  workLbl.value = 'Total No. of Working Days';
  workLbl.font = { name: FONT_FAMILY, size: 9.5, bold: true, color: { argb: 'FF0F172A' } };
  workLbl.alignment = { horizontal: 'center', vertical: 'middle' };

  ws.mergeCells(footerRow, workValStart, footerRow, workValEnd);
  styleMergedHorizontalRange(ws, footerRow, workValStart, workValEnd, metaBorder, footerBoxFill);
  const workVal = ws.getCell(footerRow, workValStart);
  workVal.value = input.totalWorkingDays;
  workVal.font = { name: FONT_FAMILY, size: 10, bold: true, color: { argb: 'FF0F172A' } };
  workVal.alignment = { horizontal: 'center', vertical: 'middle' };
  workVal.numFmt = '0';

  const raw = await wb.xlsx.writeBuffer();
  return Buffer.from(raw);
}
