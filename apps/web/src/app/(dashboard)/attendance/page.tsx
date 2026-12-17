'use client';

import { useAuth } from '@/contexts/AppContext';
import HrAttendance from '@/features/attendance/components/HRAttendance';
import EmpAttendance from '@/features/attendance/components/EmployeeAttendance';

export default function AttendancePage() {
  const { user } = useAuth();
  if (!user) return null;
  return user.role === 'hr' || user.role === 'ceo' ? <HrAttendance /> : <EmpAttendance />;
}
