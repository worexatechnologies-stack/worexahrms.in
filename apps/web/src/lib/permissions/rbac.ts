import type { UserRole } from '@hrms/shared-types';

export function isManagementUserRole(role?: UserRole | string): boolean {
  return role === 'hr' || role === 'ceo';
}

export function canAccessRole(
  userRole: UserRole | string | undefined,
  allowedRoles: UserRole[],
): boolean {
  if (!allowedRoles.length) return true;
  if (!userRole) return false;
  if (allowedRoles.includes(userRole as UserRole)) return true;
  if (userRole === 'ceo' && allowedRoles.includes('hr')) return true;
  return false;
}
