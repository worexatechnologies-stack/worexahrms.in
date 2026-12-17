'use client';

import RoleGuard from '@/features/auth/components/RoleGuard';
import Onboarding from '@/features/onboarding/components/Onboarding';

export default function OnboardingPage() {
  return (
    <RoleGuard role="hr">
      <Onboarding />
    </RoleGuard>
  );
}
