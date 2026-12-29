'use client';

import RoleGuard from '@/features/auth/components/RoleGuard';
import MyAssets from '@/features/assets/components/MyAssets';

export default function MyAssetsPage() {
  return (
    <RoleGuard role="employee">
      <MyAssets />
    </RoleGuard>
  );
}
