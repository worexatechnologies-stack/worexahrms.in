'use client';

import RoleGuard from '@/features/auth/components/RoleGuard';
import EssOnboardingPortal from '@/features/onboarding/components/EssOnboardingPortal';

export default function EssOnboardingPage() {
  return (
    <RoleGuard role="employee">
      <EssOnboardingPortal />
    </RoleGuard>
  );
}
