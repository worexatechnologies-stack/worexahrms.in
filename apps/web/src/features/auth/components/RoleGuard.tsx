'use client';

import React, { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import type { UserRole } from '@hrms/shared-types';
import { useAuth } from '@/contexts/AppContext';
import { canAccessRole } from '@/lib/permissions/rbac';

export default function RoleGuard({
  role,
  notViyana = false,
  children,
}: {
  role?: UserRole | UserRole[];
  notViyana?: boolean;
  children: React.ReactNode;
}) {
  const { user, loading } = useAuth();
  const router = useRouter();
  const isViyana = user?.company_slug === 'viyana';
  const allowedRoles = role ? (Array.isArray(role) ? role : [role]) : [];
  const hasRoleAccess = !role || canAccessRole(user?.role, allowedRoles);
  const homePath = user?.role === 'ceo' ? '/ceo-dashboard' : '/';

  useEffect(() => {
    if (loading || !user) return;
    if (!hasRoleAccess) {
      router.replace(homePath);
      return;
    }
    if (notViyana && isViyana) {
      router.replace(homePath);
    }
  }, [user, loading, hasRoleAccess, notViyana, isViyana, homePath, router]);

  if (loading || !user) return null;
  if (!hasRoleAccess) return null;
  if (notViyana && isViyana) return null;

  return <>{children}</>;
}
