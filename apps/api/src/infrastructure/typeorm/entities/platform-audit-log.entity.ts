import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { SuperAdminEntity } from './super-admin.entity';
import { CompanyEntity } from './company.entity';

@Entity({ name: 'platform_audit_logs' })
@Index(['createdAt'])
@Index(['targetCompanyId', 'createdAt'])
@Index(['superAdminId', 'createdAt'])
export class PlatformAuditLogEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'super_admin_id', type: 'uuid' })
  superAdminId!: string;

  @ManyToOne(() => SuperAdminEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'super_admin_id' })
  superAdmin!: SuperAdminEntity;

  @Column({ name: 'target_company_id', type: 'uuid', nullable: true })
  targetCompanyId!: string | null;

  @ManyToOne(() => CompanyEntity, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'target_company_id' })
  targetCompany?: CompanyEntity | null;

  @Column({ type: 'varchar', length: 100 })
  action!: string;

  @Column({ type: 'jsonb', nullable: true })
  metadata!: Record<string, unknown> | null;

  @Column({ name: 'ip_address', type: 'varchar', length: 64, nullable: true })
  ipAddress!: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}
