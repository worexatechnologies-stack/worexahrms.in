'use client';

import RoleGuard from '@/features/auth/components/RoleGuard';
import LetterStudio from '@/features/documents/components/LetterStudio';

export default function LettersPage() {
  return (
    <RoleGuard role="hr">
      <LetterStudio />
    </RoleGuard>
  );
}
