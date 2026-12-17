'use client';

import RoleGuard from '@/features/auth/components/RoleGuard';
import Helpdesk from '@/features/helpdesk/components/Helpdesk';

export default function HelpdeskPage() {
  return (
    <RoleGuard role={['hr', 'employee']}>
      <Helpdesk />
    </RoleGuard>
  );
}
