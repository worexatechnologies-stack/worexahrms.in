'use client';

import { useAuth } from '@/contexts/AppContext';
import HrWFH from '@/features/leave-management/components/HRWfh';
import EmpWFH from '@/features/leave-management/components/EmployeeWfh';

export default function WfhPage() {
  const { user } = useAuth();
  if (!user) return null;
  return user.role === 'hr' || user.role === 'ceo' ? <HrWFH /> : <EmpWFH />;
}
