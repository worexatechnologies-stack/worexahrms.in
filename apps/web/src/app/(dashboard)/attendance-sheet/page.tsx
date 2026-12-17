'use client';

import RoleGuard from '@/features/auth/components/RoleGuard';
import EmpAttendanceSheet from '@/features/attendance-sheet/components/AttendanceSheet';

export default function AttendanceSheetPage() {
  return (
    <RoleGuard role="employee">
      <EmpAttendanceSheet />
    </RoleGuard>
  );
}
