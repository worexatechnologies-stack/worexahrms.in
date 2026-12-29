'use client';

import RoleGuard from '@/features/auth/components/RoleGuard';
import Assets from '@/features/assets/components/Assets';

export default function AssetsPage() {
  return (
    <RoleGuard role="hr">
      <Assets />
    </RoleGuard>
  );
}
