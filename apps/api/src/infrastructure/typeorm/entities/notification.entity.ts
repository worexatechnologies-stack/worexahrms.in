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

@Entity({ name: 'notifications' })
@Index(['companyId', 'userId', 'role', 'isCleared', 'createdAt'])
@Index(['companyId', 'userId', 'role', 'isCleared', 'isRead'])
@Index(['companyId', 'role', 'createdAt'])
@Index(['companyId', 'eventId'])
@Index(['companyId', 'eventType'])
@Index(['companyId', 'legacyMongoId'])
export class NotificationEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'company_id', type: 'uuid' })
  companyId!: string;

  @ManyToOne(() => CompanyEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'company_id' })
  company!: CompanyEntity;

  @Column({ name: 'legacy_mongo_id', type: 'varchar', length: 24, nullable: true })
  legacyMongoId!: string | null;

  @Column({ name: 'user_id', type: 'varchar', length: 64, nullable: true })
  userId!: string | null;

  @Column({ name: 'recipient_id', type: 'varchar', length: 64, nullable: true })
  recipientId!: string | null;

  @Column({ type: 'varchar', length: 30 })
  role!: string;

  @Column({ type: 'varchar', length: 200 })
  title!: string;

  @Column({ type: 'text' })
  message!: string;

  @Column({ type: 'varchar', length: 30, default: 'info' })
  type!: string;

  @Column({ name: 'event_id', type: 'varchar', length: 255, nullable: true })
  eventId!: string | null;

  @Column({ name: 'event_type', type: 'varchar', length: 120, nullable: true })
  eventType!: string | null;

  @Column({ name: 'speak_text', type: 'text', nullable: true })
  speakText!: string | null;

  @Column({ name: 'is_read', type: 'boolean', default: false })
  isRead!: boolean;

  @Column({ name: 'is_cleared', type: 'boolean', default: false })
  isCleared!: boolean;

  @Column({ name: 'source_employee_id', type: 'varchar', length: 64, nullable: true })
  sourceEmployeeId!: string | null;

  @Column({ name: 'source_employee_name', type: 'varchar', length: 150, nullable: true })
  sourceEmployeeName!: string | null;

  @Column({ name: 'source_request_id', type: 'varchar', length: 120, nullable: true })
  sourceRequestId!: string | null;

  @Column({ type: 'jsonb', nullable: true })
  metadata!: Record<string, unknown> | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}
