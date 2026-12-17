'use client';

import { useAuth } from '@/contexts/AppContext';
import HrLeaves from '@/features/leave-management/components/LeaveRequests';
import EmpLeaves from '@/features/leave-management/components/Leaves';

export default function LeavesPage() {
  const { user } = useAuth();
  if (!user) return null;
  return user.role === 'hr' || user.role === 'ceo' ? <HrLeaves /> : <EmpLeaves />;
}
