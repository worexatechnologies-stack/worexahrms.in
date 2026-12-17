import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { CompanyEntity } from './company.entity';
import { EmployeeEntity } from './employee.entity';
import { AttendanceRecordEntity } from './attendance-record.entity';

@Entity({ name: 'break_sessions' })
@Index(['companyId', 'employeeId', 'attendanceId', 'status'])
@Index(['companyId', 'attendanceId'])
@Index(['companyId', 'status'])
@Index(['companyId', 'startedAt'])
@Index(['companyId', 'legacyMongoId'])
export class BreakSessionEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'company_id', type: 'uuid' })
  companyId!: string;

  @ManyToOne(() => CompanyEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'company_id' })
  company!: CompanyEntity;

  @Column({ name: 'employee_id', type: 'uuid' })
  employeeId!: string;

  @ManyToOne(() => EmployeeEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'employee_id' })
  employee!: EmployeeEntity;

  @Column({ name: 'attendance_id', type: 'uuid' })
  attendanceId!: string;

  @ManyToOne(() => AttendanceRecordEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'attendance_id' })
  attendance!: AttendanceRecordEntity;

  @Column({ name: 'legacy_mongo_id', type: 'varchar', length: 24, nullable: true })
  legacyMongoId!: string | null;

  @Column({ name: 'break_type', type: 'varchar', length: 30 })
  breakType!: string;

  @Column({ name: 'started_at', type: 'timestamptz' })
  startedAt!: Date;

  @Column({ name: 'expected_end_at', type: 'timestamptz', nullable: true })
  expectedEndAt!: Date | null;

  @Column({ name: 'ended_at', type: 'timestamptz', nullable: true })
  endedAt!: Date | null;

  @Column({ name: 'extension_minutes', type: 'int', default: 0 })
  extensionMinutes!: number;

  @Column({ name: 'extension_reason', type: 'text', nullable: true })
  extensionReason!: string | null;

  @Column({ name: 'extended_by', type: 'varchar', length: 64, nullable: true })
  extendedBy!: string | null;

  @Column({ name: 'extended_at', type: 'timestamptz', nullable: true })
  extendedAt!: Date | null;

  @Column({ name: 'late_start_minutes', type: 'int', default: 0 })
  lateStartMinutes!: number;

  @Column({ name: 'late_return_minutes', type: 'int', default: 0 })
  lateReturnMinutes!: number;

  @Column({ name: 'late_return_approved', type: 'boolean', default: false })
  lateReturnApproved!: boolean;

  @Column({ type: 'varchar', length: 30, default: 'active' })
  status!: string;

  @Column({ type: 'varchar', length: 30, nullable: true })
  source!: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
