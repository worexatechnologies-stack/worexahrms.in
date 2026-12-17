'use client';

import { Suspense } from 'react';
import RoleGuard from '@/features/auth/components/RoleGuard';
import Employees from '@/features/employees/components/Employees';

export default function EmployeesPage() {
  return (
    <RoleGuard role="hr">
      <Suspense fallback={<div className="loading-container"><div className="spinner" /></div>}>
        <Employees />
      </Suspense>
    </RoleGuard>
  );
}
