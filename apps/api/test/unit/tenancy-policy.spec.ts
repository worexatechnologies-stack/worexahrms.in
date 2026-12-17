import { resolveTenantPolicy } from '../../src/core/tenancy/tenant-policy';
import { hasRequiredRole } from '../../src/core/authorization/role-policy';

describe('Core Tenancy & Authorization Policies', () => {
  it('applies tenant-specific auto-break and weekend rules accurately', () => {
    expect(resolveTenantPolicy('worexa')).toEqual({
      slug: 'worexa',
      autoBreakEnabled: true,
      strictWeekendRules: true,
    });
    expect(resolveTenantPolicy('viyana')).toEqual({
      slug: 'viyana',
      autoBreakEnabled: false,
      strictWeekendRules: false,
    });
  });

  it('validates role authorization deterministically', () => {
    expect(hasRequiredRole('hr', ['hr'])).toBe(true);
    expect(hasRequiredRole('employee', ['hr'])).toBe(false);
    expect(hasRequiredRole('employee', [])).toBe(true);
  });
});
