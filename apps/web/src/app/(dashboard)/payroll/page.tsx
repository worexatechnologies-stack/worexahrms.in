'use client';

import { Suspense } from 'react';
import RoleGuard from '@/features/auth/components/RoleGuard';
import HrPayroll from '@/features/payroll/components/HRPayroll';

export default function PayrollPage() {
  return (
    <RoleGuard role="hr">
      <Suspense fallback={<div className="loading-container"><div className="spinner" /></div>}>
        <HrPayroll />
      </Suspense>
    </RoleGuard>
  );
}
