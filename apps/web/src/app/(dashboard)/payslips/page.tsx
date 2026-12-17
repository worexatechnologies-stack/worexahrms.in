'use client';

import RoleGuard from '@/features/auth/components/RoleGuard';
import EmpPayslips from '@/features/payroll/components/EmployeePayslips';

export default function PayslipsPage() {
  return (
    <RoleGuard role="employee">
      <EmpPayslips />
    </RoleGuard>
  );
}
