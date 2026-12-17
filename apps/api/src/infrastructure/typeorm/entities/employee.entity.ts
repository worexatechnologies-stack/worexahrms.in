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
import { DepartmentEntity } from './department.entity';

@Entity({ name: 'employees' })
@Unique(['companyId', 'employeeCode'])
@Unique(['companyId', 'email'])
@Index(['companyId', 'status'])
@Index(['companyId', 'department', 'status'])
@Index(['companyId', 'branch', 'status'])
@Index(['companyId', 'managerId'])
@Index(['companyId', 'legacyMongoId'])
@Index(['companyId', 'dateOfBirth'])
export class EmployeeEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'company_id', type: 'uuid' })
  companyId!: string;

  @ManyToOne(() => CompanyEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'company_id' })
  company!: CompanyEntity;

  @Column({ name: 'department_id', type: 'uuid', nullable: true })
  departmentId!: string | null;

  @ManyToOne(() => DepartmentEntity, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'department_id' })
  dept?: DepartmentEntity | null;

  @Column({ name: 'manager_id', type: 'uuid', nullable: true })
  managerId!: string | null;

  @ManyToOne(() => EmployeeEntity, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'manager_id' })
  manager?: EmployeeEntity | null;

  @Column({ name: 'legacy_mongo_id', type: 'varchar', length: 24, nullable: true })
  legacyMongoId!: string | null;

  @Column({ name: 'employee_code', type: 'varchar', length: 60 })
  employeeCode!: string;

  @Column({ type: 'varchar', length: 150 })
  name!: string;

  @Column({ type: 'varchar', length: 190 })
  email!: string;

  @Column({ type: 'varchar', length: 50, nullable: true })
  phone!: string | null;

  @Column({ type: 'varchar', length: 120, nullable: true })
  department!: string | null;

  @Column({ type: 'varchar', length: 120, nullable: true })
  designation!: string | null;

  @Column({ type: 'varchar', length: 120, nullable: true })
  branch!: string | null;

  @Column({ name: 'employment_type', type: 'varchar', length: 40, default: 'full_time' })
  employmentType!: string;

  @Column({ name: 'basic_salary', type: 'decimal', precision: 12, scale: 2, default: 0 })
  basicSalary!: string;

  @Column({ type: 'varchar', length: 30, default: 'active' })
  status!: string;

  @Column({ type: 'varchar', length: 30, default: 'employee' })
  role!: string;

  @Column({ name: 'password_hash', type: 'varchar', length: 255 })
  passwordHash!: string;

  @Column({ name: 'joining_date', type: 'date', nullable: true })
  joiningDate!: string | null;

  @Column({ name: 'date_of_birth', type: 'date', nullable: true })
  dateOfBirth!: string | null;

  @Column({ name: 'profile_image', type: 'text', nullable: true })
  profileImage!: string | null;

  @Column({ name: 'reporting_manager', type: 'varchar', length: 150, nullable: true })
  reportingManager!: string | null;

  @Column({ type: 'varchar', length: 150, nullable: true })
  shift!: string | null;

  @Column({ name: 'is_paused', type: 'boolean', default: false })
  isPaused!: boolean;

  @Column({ name: 'sound_enabled', type: 'boolean', default: true })
  soundEnabled!: boolean;

  @Column({ name: 'voice_enabled', type: 'boolean', default: true })
  voiceEnabled!: boolean;

  @Column({ name: 'voice_volume', type: 'double precision', default: 0.8 })
  voiceVolume!: number;

  @Column({ name: 'selected_voice', type: 'varchar', length: 150, nullable: true })
  selectedVoice!: string | null;

  @Column({ name: 'personal_profile', type: 'jsonb', nullable: true })
  personalProfile!: Record<string, unknown> | null;

  @Column({ name: 'emergency_contact', type: 'jsonb', nullable: true })
  emergencyContact!: Record<string, unknown> | null;

  @Column({ name: 'employment_details', type: 'jsonb', nullable: true })
  employmentDetails!: Record<string, unknown> | null;

  @Column({ name: 'compensation_details', type: 'jsonb', nullable: true })
  compensationDetails!: Record<string, unknown> | null;

  @Column({ name: 'it_profile', type: 'jsonb', nullable: true })
  itProfile!: Record<string, unknown> | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
