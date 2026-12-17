jest.mock('@nestjs/typeorm', () => ({
  InjectRepository: () => () => undefined,
}));

import { getMetadataArgsStorage } from 'typeorm';
import { TYPEORM_ENTITIES } from '../../src/infrastructure/typeorm/entities/index';
import { SuperAdminTypeormRepository } from '../../src/infrastructure/typeorm/repositories/super-admin.typeorm-repository';

describe('TypeORM 3-Tier Schema & Repositories', () => {
  it('registers all 37 Super Admin, Admin, and Employee entities with zero subscription_plans table', () => {
    const tables = getMetadataArgsStorage().tables;
    const entitySet = new Set(TYPEORM_ENTITIES);
    const registeredTableNames = tables
      .filter((t) => typeof t.target === 'function' && entitySet.has(t.target as any))
      .map((t) => t.name);

    expect(registeredTableNames).toContain('super_admins');
    expect(registeredTableNames).toContain('platform_audit_logs');
    expect(registeredTableNames).toContain('support_impersonation_sessions');
    expect(registeredTableNames).toContain('companies');
    expect(registeredTableNames).toContain('company_roles');
    expect(registeredTableNames).toContain('permissions');
    expect(registeredTableNames).toContain('role_permissions');
    expect(registeredTableNames).toContain('users');
    expect(registeredTableNames).toContain('employees');
    expect(registeredTableNames).toContain('attendance_records');
    expect(registeredTableNames).toContain('payrolls');
    expect(registeredTableNames).toContain('refresh_tokens');
    expect(registeredTableNames).not.toContain('subscription_plans');
    expect(TYPEORM_ENTITIES).toHaveLength(37);
  });

  it('persists Super Admin platform audit logs via SuperAdminTypeormRepository', async () => {
    const createMock = jest.fn((v) => ({ id: 'log-1', ...v }));
    const saveMock = jest.fn(async (v) => v);
    const repo = new SuperAdminTypeormRepository(
      { findOne: jest.fn() } as any,
      { create: createMock, save: saveMock } as any,
    );

    const log = await repo.logPlatformAction({
      superAdminId: 'sa-1',
      action: 'company.create',
      targetCompanyId: 'comp-1',
    });

    expect(createMock).toHaveBeenCalledWith(
      expect.objectContaining({ superAdminId: 'sa-1', action: 'company.create' }),
    );
    expect(saveMock).toHaveBeenCalledTimes(1);
    expect(log.action).toBe('company.create');
  });
});
