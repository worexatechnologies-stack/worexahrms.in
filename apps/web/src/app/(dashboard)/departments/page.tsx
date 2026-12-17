'use client';

import RoleGuard from '@/features/auth/components/RoleGuard';
import DepartmentsPage from '@/features/organization/components/Departments';

export default function DepartmentsRoutePage() {
  return (
    <RoleGuard role="hr" notViyana>
      <DepartmentsPage />
    </RoleGuard>
  );
}
