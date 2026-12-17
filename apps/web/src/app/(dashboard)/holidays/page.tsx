'use client';

import RoleGuard from '@/features/auth/components/RoleGuard';
import HrHolidays from '@/features/holidays/components/Holidays';

export default function HolidaysPage() {
  return (
    <RoleGuard notViyana>
      <HrHolidays />
    </RoleGuard>
  );
}
