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
import { EmployeeEntity } from './employee.entity';
import { WfhRequestEntity } from './wfh-request.entity';

@Entity({ name: 'attendance_records' })
@Unique(['companyId', 'employeeId', 'date'])
@Index(['companyId', 'date'])
@Index(['companyId', 'employeeId', 'date'])
@Index(['companyId', 'date', 'status'])
@Index(['companyId', 'isCheckedOut'])
@Index(['companyId', 'legacyMongoId'])
export class AttendanceRecordEntity {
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

  @Column({ name: 'wfh_request_id', type: 'uuid', nullable: true })
  wfhRequestId!: string | null;

  @ManyToOne(() => WfhRequestEntity, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'wfh_request_id' })
  wfhRequest?: WfhRequestEntity | null;

  @Column({ name: 'legacy_mongo_id', type: 'varchar', length: 24, nullable: true })
  legacyMongoId!: string | null;

  @Column({ type: 'date' })
  date!: string;

  @Column({ name: 'check_in', type: 'varchar', length: 16, nullable: true })
  checkIn!: string | null;

  @Column({ name: 'check_out', type: 'varchar', length: 16, nullable: true })
  checkOut!: string | null;

  @Column({ type: 'varchar', length: 30, default: 'present' })
  status!: string;

  @Column({ name: 'late_minutes', type: 'int', default: 0 })
  lateMinutes!: number;

  @Column({ name: 'lunch_late_minutes', type: 'int', default: 0 })
  lunchLateMinutes!: number;

  @Column({ name: 'evening_late_minutes', type: 'int', default: 0 })
  eveningLateMinutes!: number;

  @Column({ name: 'total_break_seconds', type: 'int', default: 0 })
  totalBreakSeconds!: number;

  @Column({ name: 'break_start_time', type: 'varchar', length: 16, nullable: true })
  breakStartTime!: string | null;

  @Column({ type: 'varchar', length: 20, default: 'office' })
  mode!: string;

  @Column({ name: 'work_mode', type: 'varchar', length: 20, default: 'office' })
  workMode!: string;

  @Column({ type: 'varchar', length: 30, nullable: true })
  source!: string | null;

  @Column({ name: 'daily_task_update', type: 'text', nullable: true })
  dailyTaskUpdate!: string | null;

  @Column({ name: 'daily_task_updated_at', type: 'timestamptz', nullable: true })
  dailyTaskUpdatedAt!: Date | null;

  @Column({ name: 'task_status', type: 'varchar', length: 30, nullable: true })
  taskStatus!: string | null;

  @Column({ name: 'active_activity_type', type: 'varchar', length: 30, default: 'working' })
  activeActivityType!: string;

  @Column({ name: 'clock_in_at', type: 'timestamptz', nullable: true })
  clockInAt!: Date | null;

  @Column({ name: 'checkout_at', type: 'timestamptz', nullable: true })
  checkoutAt!: Date | null;

  @Column({ name: 'last_resumed_at', type: 'timestamptz', nullable: true })
  lastResumedAt!: Date | null;

  @Column({ name: 'is_checked_in', type: 'boolean', default: true })
  isCheckedIn!: boolean;

  @Column({ name: 'is_checked_out', type: 'boolean', default: false })
  isCheckedOut!: boolean;

  @Column({ name: 'accumulated_work_seconds', type: 'int', default: 0 })
  accumulatedWorkSeconds!: number;

  @Column({ name: 'accumulated_meeting_seconds', type: 'int', default: 0 })
  accumulatedMeetingSeconds!: number;

  @Column({ name: 'accumulated_lunch_seconds', type: 'int', default: 0 })
  accumulatedLunchSeconds!: number;

  @Column({ name: 'accumulated_break_seconds', type: 'int', default: 0 })
  accumulatedBreakSeconds!: number;

  @Column({ name: 'accumulated_extended_break_seconds', type: 'int', default: 0 })
  accumulatedExtendedBreakSeconds!: number;

  @Column({ name: 'wfh_working_seconds', type: 'int', default: 0 })
  wfhWorkingSeconds!: number;

  @Column({ name: 'office_working_seconds', type: 'int', default: 0 })
  officeWorkingSeconds!: number;

  @Column({ name: 'presence_pause_seconds', type: 'int', default: 0 })
  presencePauseSeconds!: number;

  @Column({ name: 'approved_late_break_seconds', type: 'int', default: 0 })
  approvedLateBreakSeconds!: number;

  @Column({ name: 'required_work_seconds', type: 'int', default: 28800 })
  requiredWorkSeconds!: number;

  @Column({ name: 'overtime_seconds', type: 'int', default: 0 })
  overtimeSeconds!: number;

  @Column({ name: 'overtime_hours', type: 'varchar', length: 16, nullable: true })
  overtimeHours!: string | null;

  @Column({ name: 'worked_seconds', type: 'int', default: 0 })
  workedSeconds!: number;

  @Column({ name: 'working_hours', type: 'varchar', length: 16, nullable: true })
  workingHours!: string | null;

  @Column({ name: 'net_working_hours', type: 'varchar', length: 16, nullable: true })
  netWorkingHours!: string | null;

  @Column({ name: 'is_paused', type: 'boolean', default: false })
  isPaused!: boolean;

  @Column({ name: 'hr_timer_paused', type: 'boolean', default: false })
  hrTimerPaused!: boolean;

  @Column({ name: 'hr_pause_started_at', type: 'timestamptz', nullable: true })
  hrPauseStartedAt!: Date | null;

  @Column({ name: 'hr_pause_reason', type: 'varchar', length: 255, nullable: true })
  hrPauseReason!: string | null;

  @Column({ name: 'hr_pause_by', type: 'varchar', length: 64, nullable: true })
  hrPauseBy!: string | null;

  @Column({ name: 'hr_pause_by_name', type: 'varchar', length: 120, nullable: true })
  hrPauseByName!: string | null;

  @Column({ name: 'paused_at', type: 'timestamptz', nullable: true })
  pausedAt!: Date | null;

  @Column({ name: 'paused_by', type: 'varchar', length: 64, nullable: true })
  pausedBy!: string | null;

  @Column({ name: 'pause_reason', type: 'varchar', length: 255, nullable: true })
  pauseReason!: string | null;

  @Column({ name: 'resumed_at', type: 'timestamptz', nullable: true })
  resumedAt!: Date | null;

  @Column({ name: 'resumed_by', type: 'varchar', length: 64, nullable: true })
  resumedBy!: string | null;

  @Column({ name: 'hr_force_stopped', type: 'boolean', default: false })
  hrForceStopped!: boolean;

  @Column({ name: 'hr_force_stop_reason', type: 'varchar', length: 255, nullable: true })
  hrForceStopReason!: string | null;

  @Column({ name: 'hr_force_stop_by', type: 'varchar', length: 64, nullable: true })
  hrForceStopBy!: string | null;

  @Column({ name: 'hr_force_stop_at', type: 'timestamptz', nullable: true })
  hrForceStopAt!: Date | null;

  @Column({ name: 'presence_resume_activity_type', type: 'varchar', length: 30, nullable: true })
  presenceResumeActivityType!: string | null;

  @Column({ name: 'activity_paused_by_meeting', type: 'varchar', length: 30, nullable: true })
  activityPausedByMeeting!: string | null;

  @Column({ name: 'meeting_start_during_break_at', type: 'timestamptz', nullable: true })
  meetingStartDuringBreakAt!: Date | null;

  @Column({ name: 'checkin_lat', type: 'decimal', precision: 10, scale: 7, nullable: true })
  checkinLat!: string | null;

  @Column({ name: 'checkin_lng', type: 'decimal', precision: 10, scale: 7, nullable: true })
  checkinLng!: string | null;

  @Column({ name: 'checkin_accuracy', type: 'varchar', length: 50, nullable: true })
  checkinAccuracy!: string | null;

  @Column({ name: 'checkin_location', type: 'varchar', length: 150, nullable: true })
  checkinLocation!: string | null;

  @Column({ name: 'checkin_device', type: 'varchar', length: 150, nullable: true })
  checkinDevice!: string | null;

  @Column({ name: 'checkin_user_agent', type: 'varchar', length: 500, nullable: true })
  checkinUserAgent!: string | null;

  @Column({ name: 'checkin_platform', type: 'varchar', length: 100, nullable: true })
  checkinPlatform!: string | null;

  @Column({ name: 'checkin_language', type: 'varchar', length: 50, nullable: true })
  checkinLanguage!: string | null;

  @Column({ name: 'checkin_screen', type: 'varchar', length: 50, nullable: true })
  checkinScreen!: string | null;

  @Column({ name: 'checkin_timezone', type: 'varchar', length: 100, nullable: true })
  checkinTimezone!: string | null;

  @Column({ type: 'jsonb', nullable: true })
  breaks!: unknown;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
