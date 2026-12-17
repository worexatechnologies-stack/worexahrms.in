import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { CompanyEntity } from './company.entity';
import { EmployeeEntity } from './employee.entity';
import { AttendanceRecordEntity } from './attendance-record.entity';

@Entity({ name: 'break_requests' })
@Index(['companyId', 'status', 'createdAt'])
@Index(['companyId', 'employeeId', 'date', 'status'])
@Index(['companyId', 'legacyMongoId'])
export class BreakRequestEntity {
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

  @Column({ name: 'attendance_id', type: 'uuid', nullable: true })
  attendanceId!: string | null;

  @ManyToOne(() => AttendanceRecordEntity, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'attendance_id' })
  attendance?: AttendanceRecordEntity | null;

  @Column({ name: 'legacy_mongo_id', type: 'varchar', length: 24, nullable: true })
  legacyMongoId!: string | null;

  @Column({ type: 'date' })
  date!: string;

  @Column({ name: 'request_time', type: 'varchar', length: 16, nullable: true })
  requestTime!: string | null;

  @Column({ name: 'request_type', type: 'varchar', length: 40 })
  requestType!: string;

  @Column({ name: 'break_type', type: 'varchar', length: 30, nullable: true })
  breakType!: string | null;

  @Column({ name: 'requested_minutes', type: 'int', nullable: true })
  requestedMinutes!: number | null;

  @Column({ name: 'approved_minutes', type: 'int', nullable: true })
  approvedMinutes!: number | null;

  @Column({ name: 'duration_minutes', type: 'int', nullable: true })
  durationMinutes!: number | null;

  @Column({ name: 'extend_minutes', type: 'int', nullable: true })
  extendMinutes!: number | null;

  @Column({ name: 'late_return_seconds', type: 'int', nullable: true })
  lateReturnSeconds!: number | null;

  @Column({ name: 'working_seconds_credited', type: 'int', nullable: true })
  workingSecondsCredited!: number | null;

  @Column({ type: 'text', nullable: true })
  reason!: string | null;

  @Column({ type: 'varchar', length: 30, default: 'pending' })
  status!: string;

  @Column({ name: 'approved_by', type: 'varchar', length: 64, nullable: true })
  approvedBy!: string | null;

  @Column({ name: 'approved_at', type: 'timestamptz', nullable: true })
  approvedAt!: Date | null;

  @Column({ name: 'rejected_by', type: 'varchar', length: 64, nullable: true })
  rejectedBy!: string | null;

  @Column({ name: 'rejected_at', type: 'timestamptz', nullable: true })
  rejectedAt!: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}
