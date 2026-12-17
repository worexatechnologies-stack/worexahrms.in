import api from '@/lib/api/client';

export interface MonthlyAttendanceExcelParams {
  month?: string;
  date?: string;
  department?: string;
  search?: string;
}

/**
 * Downloads the styled Monthly Employee Attendance matrix workbook (.xlsx)
 * from GET /api/v1/attendance/monthly-excel.
 */
export async function downloadMonthlyAttendanceExcel(
  params: MonthlyAttendanceExcelParams = {},
): Promise<void> {
  const cleanParams: Record<string, string> = {};
  if (params.month) cleanParams.month = params.month;
  if (params.date) cleanParams.date = params.date;
  if (params.department && params.department !== 'all') {
    cleanParams.department = params.department;
  }
  if (params.search?.trim()) {
    cleanParams.search = params.search.trim();
  }

  const res = await api.get('/attendance/monthly-excel', {
    params: cleanParams,
    responseType: 'blob',
  });

  const fallbackMonth =
    cleanParams.month ||
    (cleanParams.date ? cleanParams.date.slice(0, 7) : '') ||
    new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }).slice(0, 7);

  let filename = `Monthly_Employee_Attendance_${fallbackMonth}.xlsx`;
  const disposition = String(res.headers?.['content-disposition'] || '');
  const match = disposition.match(/filename="([^"]+)"/i);
  if (match?.[1]) {
    filename = match[1];
  }

  const blob = new Blob([res.data], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
