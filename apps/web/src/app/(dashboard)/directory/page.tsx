'use client';

import { Suspense } from 'react';
import RoleGuard from '@/features/auth/components/RoleGuard';
import EmpDirectory from '@/features/employees/components/Directory';

export default function DirectoryPage() {
  return (
    <RoleGuard role="employee">
      <Suspense fallback={<div className="loading-container"><div className="spinner" /></div>}>
        <EmpDirectory />
      </Suspense>
    </RoleGuard>
  );
}
