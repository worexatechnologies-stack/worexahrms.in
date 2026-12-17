import { UserRole } from '@hrms/shared-types';

export function hasRequiredRole(
  userRole: UserRole | string | undefined,
  requiredRoles: UserRole[],
): boolean {
  if (!requiredRoles.length) return true;
  if (!userRole) return false;
  return requiredRoles.includes(userRole as UserRole);
}
