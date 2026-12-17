import 'reflect-metadata';
import * as bcrypt from 'bcryptjs';
import AppDataSource from '../data-source';
import { PermissionEntity, SuperAdminEntity } from '../entities/index';

const DEFAULT_PERMISSIONS: Array<{ key: string; description: string }> = [
  { key: 'employees.read', description: 'View company employees and profiles' },
  { key: 'employees.write', description: 'Create, update, and deactivate employees' },
  { key: 'attendance.read', description: 'View daily attendance and monthly sheets' },
  { key: 'attendance.override', description: 'Manual attendance overrides, timer pause/resume, break approvals' },
  { key: 'leaves.decide', description: 'Approve or reject employee leave and WFH requests' },
  { key: 'payroll.write', description: 'Generate and update draft payroll records' },
  { key: 'payroll.publish', description: 'Publish payslips to employees' },
  { key: 'departments.write', description: 'Manage departments and teams' },
  { key: 'settings.write', description: 'Update company attendance and shift settings' },
  { key: 'reports.read', description: 'View executive dashboards and activity logs' },
  { key: 'roles.manage', description: 'Manage company RBAC roles and permissions' },
];

async function seedTypeormDatabase() {
  await AppDataSource.initialize();
  try {
    const permRepo = AppDataSource.getRepository(PermissionEntity);
    const superAdminRepo = AppDataSource.getRepository(SuperAdminEntity);

    for (const perm of DEFAULT_PERMISSIONS) {
      await permRepo.upsert(perm, ['key']);
    }

    const email = (process.env.SUPER_ADMIN_EMAIL || 'superadmin@worexa.local')
      .trim()
      .toLowerCase();
    const name = process.env.SUPER_ADMIN_NAME || 'Platform Super Admin';
    const rawPassword =
      process.env.SUPER_ADMIN_PASSWORD || 'SuperAdmin!2026';

    const existing = await superAdminRepo.findOne({ where: { email } });
    if (!existing) {
      const passwordHash = await bcrypt.hash(rawPassword, 12);
      await superAdminRepo.save(
        superAdminRepo.create({
          name,
          email,
          passwordHash,
          status: 'active',
          mfaEnabled: false,
        }),
      );
      console.log(`[TypeORM Seed] Created Super Admin: ${email}`);
    } else {
      console.log(`[TypeORM Seed] Super Admin already exists: ${email}`);
    }

    const permCount = await permRepo.count();
    const saCount = await superAdminRepo.count();
    console.log(
      `[TypeORM Seed] Completed cleanly (permissions=${permCount}, super_admins=${saCount}).`,
    );
  } finally {
    await AppDataSource.destroy();
  }
}

seedTypeormDatabase().catch((err) => {
  console.error('[TypeORM Seed Error]', err);
  process.exit(1);
});
