import ExcelJS from 'exceljs';
import { sanitizeSpreadsheetCell } from '@hrms/shared-utils';

const STATUS_LABELS: Record<string, string> = {
  pending: 'Pending',
  in_progress: 'In Progress',
  partially_completed: 'Partially Completed',
  completed: 'Completed',
  blocked: 'Blocked',
};

const THIN_BORDER: Partial<ExcelJS.Borders> = {
  top: { style: 'thin', color: { argb: 'FF0F172A' } },
  left: { style: 'thin', color: { argb: 'FF0F172A' } },
  bottom: { style: 'thin', color: { argb: 'FF0F172A' } },
  right: { style: 'thin', color: { argb: 'FF0F172A' } },
};

/**
 * Generates an Excel workbook matching the exact 10-column layout of
 * `Daily day updated sheet .xlsx`:
 * Sl no | Date | Assigned Task | Daily Target | Completed Task | Pending Task | Completion % | Status | Remarks | Team Leader Review
 */
export async function buildDailyWorkTasksWorkbookBuffer(payload: {
  tasks: Array<{
    sl_no: number;
    task_date: string;
    assigned_task: string;
    daily_target: string;
    completed_task: string;
    pending_task: string;
    completion_percent: number;
    status: string;
    remarks: string;
    team_leader_review?: string;
    employee_name?: string;
  }>;
  filenameLabel?: string;
  includeTlReview?: boolean;
}): Promise<{ buffer: Buffer; filename: string }> {
  const includeTlReview = payload.includeTlReview !== false;
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Worexa HRMS';
  wb.created = new Date();

  const ws = wb.addWorksheet('Daily Work Update');
  const columns = [
    { width: 8 },
    { width: 14 },
    { width: 28 },
    { width: 26 },
    { width: 28 },
    { width: 26 },
    { width: 15 },
    { width: 18 },
    { width: 24 },
  ];
  const headers = [
    'Sl no',
    'Date',
    'Assigned Task',
    'Daily Target',
    'Completed Task',
    'Pending Task',
    'Completion %',
    'Status',
    'Remarks',
  ];

  if (includeTlReview) {
    columns.push({ width: 28 });
    headers.push('Team Leader Review');
  }

  ws.columns = columns;

  const headerRow = ws.addRow(headers);
  headerRow.height = 24;
  headerRow.eachCell((cell) => {
    cell.font = { bold: true, size: 12, name: 'Aptos Narrow', color: { argb: 'FF0F172A' } };
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    cell.border = THIN_BORDER;
  });

  for (const task of payload.tasks) {
    const pct = Math.min(100, Math.max(0, Number(task.completion_percent ?? 0)));
    const statusText = STATUS_LABELS[String(task.status || '').toLowerCase()] || task.status || 'Pending';

    const rowValues: Array<string | number> = [
      task.sl_no,
      sanitizeSpreadsheetCell(task.task_date),
      sanitizeSpreadsheetCell(task.assigned_task),
      sanitizeSpreadsheetCell(task.daily_target || '-'),
      sanitizeSpreadsheetCell(task.completed_task || '-'),
      sanitizeSpreadsheetCell(task.pending_task || '-'),
      `${pct}%`,
      sanitizeSpreadsheetCell(statusText),
      sanitizeSpreadsheetCell(task.remarks || '-'),
    ];
    if (includeTlReview) {
      rowValues.push(sanitizeSpreadsheetCell(task.team_leader_review || '-'));
    }

    const row = ws.addRow(rowValues);

    row.eachCell((cell, colNum) => {
      cell.font = { size: 11, name: 'Aptos Narrow', color: { argb: 'FF0F172A' } };
      cell.border = THIN_BORDER;
      cell.alignment = {
        vertical: 'middle',
        horizontal: colNum === 1 || colNum === 2 || colNum === 7 || colNum === 8 ? 'center' : 'left',
        wrapText: true,
      };
    });
  }

  ws.views = [{ state: 'frozen', ySplit: 1 }];

  const rawBuffer = await wb.xlsx.writeBuffer();
  const buffer = Buffer.isBuffer(rawBuffer) ? rawBuffer : Buffer.from(rawBuffer as ArrayBuffer);
  const safeLabel = String(payload.filenameLabel || 'daily-work-update')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 60);

  return {
    buffer,
    filename: `daily_work_update_${safeLabel}.xlsx`,
  };
}
