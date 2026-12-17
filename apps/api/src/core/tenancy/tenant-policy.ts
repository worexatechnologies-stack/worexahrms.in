export interface TenantAttendancePolicy {
  slug: string;
  autoBreakEnabled: boolean;
  strictWeekendRules: boolean;
}

export function resolveTenantPolicy(slug: string): TenantAttendancePolicy {
  const isViyana = slug === 'viyana';
  return {
    slug,
    autoBreakEnabled: !isViyana,
    strictWeekendRules: !isViyana,
  };
}
