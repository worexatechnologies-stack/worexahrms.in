'use client';

import RoleGuard from '@/features/auth/components/RoleGuard';
import ClockInOverride from '@/features/attendance/components/ClockInOverride';

export default function ClockInOverridePage() {
  return (
    <RoleGuard role="hr">
      <ClockInOverride />
    </RoleGuard>
  );
}
