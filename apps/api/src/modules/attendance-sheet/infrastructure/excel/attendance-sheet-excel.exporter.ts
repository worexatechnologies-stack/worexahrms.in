import ExcelJS from 'exceljs';
import { sanitizeSpreadsheetCell } from '@hrms/shared-utils';

export async function buildAttendanceSheetWorkbookBuffer(sheet: any): Promise<{
  buffer: Buffer;
  filename: string;
}> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Worexa HRMS';
  wb.created = new Date();

  const ws = wb.addWorksheet('Attendance Sheet');
  ws.columns = [
    { width: 14 },
    { width: 14 },
    { width: 22 },
    { width: 13 },
    { width: 13 },
    { width: 18 },
    { width: 16 },
    { width: 10 },
    { width: 12 },
    { width: 42 },
    { width: 14 },
  ];

  ws.mergeCells('A1:K1');
  const titleCell = ws.getCell('A1');
  titleCell.value = sanitizeSpreadsheetCell(
    `ATTENDANCE SHEET — ${sheet.employee.name} (${sheet.employee.employee_code || 'N/A'})`,
  );
  titleCell.font = { bold: true, size: 14, color: { argb: 'FFFFFFFF' } };
  titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
  titleCell.alignment = { horizontal: 'center', vertical: 'middle' };
  ws.getRow(1).height = 28;

  ws.mergeCells('A2:K2');
  const subCell = ws.getCell('A2');
  subCell.value = sanitizeSpreadsheetCell(
    `Period: ${sheet.period.from} to ${sheet.period.to} | Department: ${sheet.employee.department || '-'} | Designation: ${sheet.employee.designation || '-'}`,
  );
  subCell.font = { size: 10, color: { argb: 'FF334155' } };
  subCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
  subCell.alignment = { horizontal: 'center', vertical: 'middle' };
  ws.getRow(2).height = 22;

  const headerRow = ws.addRow([
    'Date',
    'Day',
    'Status',
    'Check In',
    'Check Out',
    'Worked Time',
    'Break Time',
    'Mode',
    'Late (Min)',
    'Daily Task Update',
    'Task Status',
  ]);
  headerRow.height = 24;
  headerRow.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };
    cell.alignment = { horizontal: 'center', vertical: 'middle' };
  });

  const statusFill: Record<string, string> = {
    present: 'FFDCFCE7',
    late: 'FFFEF3C7',
    absent: 'FFFEE2E2',
    half_day: 'FFE0E7FF',
    on_leave: 'FFEDE9FE',
    holiday: 'FFE0F2FE',
    week_off: 'FFF1F5F9',
  };

  for (const r of sheet.rows) {
    const row = ws.addRow([
      sanitizeSpreadsheetCell(r.date),
      sanitizeSpreadsheetCell(r.day),
      sanitizeSpreadsheetCell(r.status_label),
      sanitizeSpreadsheetCell(r.check_in_display),
      sanitizeSpreadsheetCell(r.check_out_display),
      sanitizeSpreadsheetCell(r.worked_formatted),
      sanitizeSpreadsheetCell(r.break_formatted),
      sanitizeSpreadsheetCell(String(r.mode || '-').toUpperCase()),
      Number(r.late_minutes || 0),
      sanitizeSpreadsheetCell(r.daily_task_update || '-'),
      sanitizeSpreadsheetCell(r.task_status ? String(r.task_status).toUpperCase() : '-'),
    ]);
    const bg = statusFill[r.status] || 'FFFFFFFF';
    row.getCell(3).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } };
    row.getCell(3).font = { bold: true, size: 10 };
    row.eachCell((cell) => {
      cell.border = {
        top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
      };
    });
  }

  ws.addRow([]);
  const sumHeader = ws.addRow([
    'SUMMARY',
    `Working Days: ${sheet.summary.total_working_days}`,
    `Present: ${sheet.summary.present_days}`,
    `Late: ${sheet.summary.late_days}`,
    `Absent: ${sheet.summary.absent_days}`,
    `Leaves: ${sheet.summary.leave_days}`,
    `WFH: ${sheet.summary.wfh_days}`,
    `Rate: ${sheet.summary.attendance_rate}%`,
    `Worked: ${sheet.summary.total_worked_formatted}`,
    `Breaks: ${sheet.summary.total_break_formatted}`,
    '',
  ]);
  sumHeader.font = { bold: true, size: 10 };

  const raw = await wb.xlsx.writeBuffer();
  const safeName = (sheet.employee.name || 'Employee').replace(/[^a-zA-Z0-9_-]/g, '_');
  const safeFrom = String(sheet.period.from || '').replace(/[^a-zA-Z0-9_-]/g, '_');
  const safeTo = String(sheet.period.to || '').replace(/[^a-zA-Z0-9_-]/g, '_');
  const filename = `Attendance_Sheet_${safeName}_${safeFrom}_to_${safeTo}.xlsx`;
  return { buffer: Buffer.from(raw), filename };
}
