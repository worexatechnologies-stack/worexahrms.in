'use client';

import RoleGuard from '@/features/auth/components/RoleGuard';
import CeoDashboard from '@/features/dashboard/components/CeoDashboard';

export default function CeoDashboardPage() {
  return (
    <RoleGuard role="ceo">
      <CeoDashboard />
    </RoleGuard>
  );
}
