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

@Entity({ name: 'performance_reviews' })
@Index(['companyId', 'employeeId'])
@Index(['companyId', 'status'])
export class PerformanceReviewEntity {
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

  @Column({ type: 'varchar', length: 200 })
  title!: string;

  @Column({ name: 'reviewer_id', type: 'varchar', length: 64 })
  reviewerId!: string;

  @Column({ type: 'varchar', length: 30, default: 'quarterly' })
  type!: string;

  @Column({ type: 'varchar', length: 40, nullable: true })
  period!: string | null;

  @Column({ name: 'cycle_id', type: 'varchar', length: 64, nullable: true })
  cycleId!: string | null;

  @Column({ type: 'varchar', length: 30, default: 'pending' })
  status!: string;

  @Column({ type: 'jsonb', nullable: true })
  ratings!: unknown;

  @Column({ type: 'text', nullable: true })
  comments!: string | null;

  @Column({ type: 'text', nullable: true })
  strengths!: string | null;

  @Column({ type: 'text', nullable: true })
  improvements!: string | null;

  @Column({ name: 'overall_rating', type: 'double precision', default: 0 })
  overallRating!: number;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
