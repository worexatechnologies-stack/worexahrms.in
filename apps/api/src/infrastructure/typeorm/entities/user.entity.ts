import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';
import { CompanyEntity } from './company.entity';
import { CompanyRoleEntity } from './company-role.entity';

@Entity({ name: 'users' })
@Unique(['companyId', 'email'])
@Index(['companyId', 'legacyMongoId'])
export class UserEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'company_id', type: 'uuid' })
  companyId!: string;

  @ManyToOne(() => CompanyEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'company_id' })
  company!: CompanyEntity;

  @Column({ name: 'role_id', type: 'uuid', nullable: true })
  roleId!: string | null;

  @ManyToOne(() => CompanyRoleEntity, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'role_id' })
  assignedRole?: CompanyRoleEntity | null;

  @Column({ name: 'legacy_mongo_id', type: 'varchar', length: 24, nullable: true })
  legacyMongoId!: string | null;

  @Column({ type: 'varchar', length: 150 })
  name!: string;

  @Column({ type: 'varchar', length: 190 })
  email!: string;

  @Column({ name: 'password_hash', type: 'varchar', length: 255 })
  passwordHash!: string;

  @Column({ type: 'varchar', length: 30, default: 'admin' })
  role!: string;

  @Column({ name: 'is_company_owner', type: 'boolean', default: false })
  isCompanyOwner!: boolean;

  @Column({ name: 'created_by_id', type: 'uuid', nullable: true })
  createdById!: string | null;

  @Column({ type: 'varchar', length: 30, default: 'active' })
  status!: string;

  @Column({ name: 'profile_image', type: 'text', nullable: true })
  profileImage!: string | null;

  @Column({ type: 'varchar', length: 120, nullable: true })
  branch!: string | null;

  @Column({ type: 'varchar', length: 120, nullable: true })
  department!: string | null;

  @Column({ type: 'varchar', length: 120, nullable: true })
  designation!: string | null;

  @Column({ name: 'employee_code', type: 'varchar', length: 60, nullable: true })
  employeeCode!: string | null;

  @Column({ name: 'joining_date', type: 'date', nullable: true })
  joiningDate!: string | null;

  @Column({ type: 'varchar', length: 50, nullable: true })
  phone!: string | null;

  @Column({ name: 'reporting_manager', type: 'varchar', length: 150, nullable: true })
  reportingManager!: string | null;

  @Column({ name: 'sound_enabled', type: 'boolean', default: true })
  soundEnabled!: boolean;

  @Column({ name: 'voice_enabled', type: 'boolean', default: true })
  voiceEnabled!: boolean;

  @Column({ name: 'voice_volume', type: 'double precision', default: 0.8 })
  voiceVolume!: number;

  @Column({ name: 'selected_voice', type: 'varchar', length: 150, nullable: true })
  selectedVoice!: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
