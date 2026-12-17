import ExcelJS from 'exceljs';
import {
  buildMonthlyAttendanceMatrixWorkbookBuffer,
  MonthlyAttendanceCode,
  MonthlyAttendanceDayHeader,
} from '../infrastructure/excel/monthly-attendance-excel.exporter';

describe('Monthly Attendance Excel Matrix Exporter', () => {
  const buildAugustDays = (count = 31): MonthlyAttendanceDayHeader[] => {
    const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    return Array.from({ length: count }, (_, idx) => {
      const dt = new Date(Date.UTC(2028, 7, idx + 1)); // Aug 2028 (starts Tuesday)
      const dow = dt.getUTCDay();
      return {
        date: dt.toISOString().slice(0, 10),
        dayLabel: String(idx + 1).padStart(2, '0'),
        weekdayLabel: weekdays[dow],
        isSunday: dow === 0,
      };
    });
  };

  it('uses P (Present), H (Half Day), A (Absent), SL, L, PH with balanced alignment and live COUNTIF formulas', async () => {
    const days = buildAugustDays(31);
    const codes1: MonthlyAttendanceCode[] = days.map((d, i) => {
      if (d.isSunday || d.weekdayLabel === 'Sat') return '';
      if (i === 0) return 'H'; // Half Day
      if (i === 3) return 'L'; // Paid Leave
      if (i === 13) return 'PH'; // Public Holiday
      if (i === 15) return 'SL'; // Sick Leave
      if (i === 16) return 'A'; // Absent
      return 'P'; // Present
    });
    const expectedPresentEquivalent =
      codes1.filter((c) => c === 'P').length + codes1.filter((c) => c === 'H').length * 0.5;

    const buffer = await buildMonthlyAttendanceMatrixWorkbookBuffer({
      monthName: 'August',
      year: 2028,
      startDateLabel: '1-Aug',
      endDateLabel: '31-Aug',
      days,
      employees: [
        {
          employeeCode: 'EMP001',
          employeeName: 'Employee 01',
          title: 'Software Engineer',
          department: 'Engineering',
          codes: codes1,
        },
        {
          employeeCode: 'EMP002',
          employeeName: '=HYPERLINK("http://evil","Trap")',
          title: '@Manager',
          department: '+Operations',
          codes: days.map(() => 'A'),
        },
      ],
      totalWorkingDays: 22,
    });

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer as any);
    const ws = wb.getWorksheet('Monthly Attendance')!;
    expect(ws).toBeDefined();

    // Title
    expect(ws.getCell(2, 1).value).toBe('MONTHLY EMPLOYEE ATTENDANCE');
    expect(ws.getCell(2, 1).font?.bold).toBe(true);

    // Metadata labels & values (cols 1..2, 8..12, 20..24, 36..37 for 31 days)
    expect(ws.getCell(4, 1).value).toBe('Month');
    expect(ws.getCell(5, 1).value).toBe('August');
    expect(ws.getCell(4, 8).value).toBe('Year');
    expect(ws.getCell(5, 8).value).toBe(2028);
    expect(ws.getCell(4, 22).value).toBe('Start Date');
    expect(ws.getCell(5, 22).value).toBe('1-Aug');
    expect(ws.getCell(4, 36).value).toBe('End Date');
    expect(ws.getCell(5, 36).value).toBe('31-Aug');

    // 6-item Legend row (row 7)
    const row7Values = ws.getRow(7).values as Array<string | undefined>;
    for (const expected of [
      'Present',
      'P',
      'Half Day',
      'H',
      'Absent',
      'A',
      'Sick Leave',
      'SL',
      'Paid Leave',
      'L',
      'Public Holiday',
      'PH',
    ]) {
      expect(row7Values).toContain(expected);
    }

    // Two-row merged headers (rows 9 & 10)
    expect(ws.getCell(9, 1).value).toBe('ID');
    expect(ws.getCell(9, 2).value).toBe('Employee Name');
    expect(ws.getCell(9, 3).value).toBe('Title');
    expect(ws.getCell(9, 4).value).toBe('Department');
    expect(ws.getCell(9, 5).value).toBe('01');
    expect(ws.getCell(10, 5).value).toBe('Tue');
    expect(ws.getCell(9, 35).value).toBe('31');
    expect(ws.getCell(10, 35).value).toBe('Thu');
    expect(ws.getCell(9, 36).value).toBe('Total\nPresent\nDays');
    expect(ws.getCell(9, 37).value).toBe('Signature');

    // Formula + cached result + green column styling on Total Present Days (row 11, col 36)
    const totalCell = ws.getCell(11, 36).value as ExcelJS.CellFormulaValue;
    expect(totalCell.formula).toBe('COUNTIF(E11:AI11,"P")+0.5*COUNTIF(E11:AI11,"H")');
    expect(totalCell.result).toBe(expectedPresentEquivalent);
    expect((ws.getCell(9, 36).fill as ExcelJS.FillPattern).fgColor?.argb).toBe('FFDCFCE7');
    expect((ws.getCell(11, 36).fill as ExcelJS.FillPattern).fgColor?.argb).toBe('FFECFDF5');

    // Present ('P') green color, Absent ('A') dark red color, Half Day ('H') border
    expect(ws.getCell(11, 5).value).toBe('H');
    expect(ws.getCell(11, 5).border?.top?.style).toBe('thin');
    expect((ws.getCell(11, 6).fill as ExcelJS.FillPattern).fgColor?.argb).toBe('FF22C55E'); // Present P
    expect(ws.getCell(11, 6).font?.color?.argb).toBe('FFFFFFFF');
    expect((ws.getCell(12, 5).fill as ExcelJS.FillPattern).fgColor?.argb).toBe('FFB91C1C'); // Absent A (dark red)
    expect(ws.getCell(12, 5).font?.color?.argb).toBe('FFFFFFFF');

    // Formula injection sanitization on Employee 2 row (row 12)
    expect(ws.getCell(12, 2).value).toBe('\'=HYPERLINK("http://evil","Trap")');
    expect(ws.getCell(12, 3).value).toBe('\'@Manager');
    expect(ws.getCell(12, 4).value).toBe('\'+Operations');

    // Footer row (row 14: 11 + 2 employees + 1 spacer = 14)
    expect(ws.getCell(14, 1).value).toBe("Manager's Signature");
    expect(ws.getCell(14, 30).value).toBe('Total No. of Working Days');
    expect(ws.getCell(14, 36).value).toBe(22);
  });

  it('handles 28-day February without overlapping legend or metadata pills', async () => {
    const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const days: MonthlyAttendanceDayHeader[] = Array.from({ length: 28 }, (_, idx) => {
      const dt = new Date(Date.UTC(2027, 1, idx + 1));
      return {
        date: dt.toISOString().slice(0, 10),
        dayLabel: String(idx + 1).padStart(2, '0'),
        weekdayLabel: weekdays[dt.getUTCDay()],
        isSunday: dt.getUTCDay() === 0,
      };
    });

    const buffer = await buildMonthlyAttendanceMatrixWorkbookBuffer({
      monthName: 'February',
      year: 2027,
      startDateLabel: '1-Feb',
      endDateLabel: '28-Feb',
      days,
      employees: [
        {
          employeeCode: 'E01',
          employeeName: 'Alex',
          title: 'QA',
          department: 'Quality',
          codes: days.map(() => 'P'),
        },
      ],
      totalWorkingDays: 24,
    });

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer as any);
    const ws = wb.getWorksheet('Monthly Attendance')!;

    expect(ws.getCell(5, 1).value).toBe('February');
    expect(ws.getCell(5, 33).value).toBe('28-Feb'); // totalCols = 34, totalPresentCol = 33
    expect(ws.getCell(9, 33).value).toBe('Total\nPresent\nDays');
    expect(ws.getCell(9, 34).value).toBe('Signature');
    expect((ws.getCell(11, 33).value as ExcelJS.CellFormulaValue).formula).toBe(
      'COUNTIF(E11:AF11,"P")+0.5*COUNTIF(E11:AF11,"H")',
    );
  });
});
