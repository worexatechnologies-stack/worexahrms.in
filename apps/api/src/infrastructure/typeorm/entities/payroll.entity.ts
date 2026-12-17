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

@Entity({ name: 'payrolls' })
@Unique(['companyId', 'employeeId', 'month', 'year'])
@Index(['companyId', 'year', 'month'])
@Index(['companyId', 'employeeId', 'year'])
@Index(['companyId', 'legacyMongoId'])
export class PayrollEntity {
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

  @Column({ name: 'legacy_mongo_id', type: 'varchar', length: 24, nullable: true })
  legacyMongoId!: string | null;

  @Column({ type: 'int' })
  month!: number;

  @Column({ type: 'int' })
  year!: number;

  @Column({ name: 'basic_salary', type: 'decimal', precision: 12, scale: 2 })
  basicSalary!: string;

  @Column({ type: 'decimal', precision: 12, scale: 2, default: 0 })
  allowances!: string;

  @Column({ name: 'epf_deduction', type: 'decimal', precision: 12, scale: 2, default: 0 })
  epfDeduction!: string;

  @Column({ name: 'pt_deduction', type: 'decimal', precision: 12, scale: 2, default: 0 })
  ptDeduction!: string;

  @Column({ name: 'esic_deduction', type: 'decimal', precision: 12, scale: 2, default: 0 })
  esicDeduction!: string;

  @Column({ name: 'lwf_deduction', type: 'decimal', precision: 12, scale: 2, default: 0 })
  lwfDeduction!: string;

  @Column({ name: 'tds_deduction', type: 'decimal', precision: 12, scale: 2, default: 0 })
  tdsDeduction!: string;

  @Column({ name: 'lop_days', type: 'decimal', precision: 6, scale: 2, default: 0 })
  lopDays!: string;

  @Column({ name: 'lop_deduction', type: 'decimal', precision: 12, scale: 2, default: 0 })
  lopDeduction!: string;

  @Column({ name: 'other_deductions', type: 'decimal', precision: 12, scale: 2, default: 0 })
  otherDeductions!: string;

  @Column({ type: 'decimal', precision: 12, scale: 2, default: 0 })
  deductions!: string;

  @Column({ name: 'net_salary', type: 'decimal', precision: 12, scale: 2 })
  netSalary!: string;

  @Column({ type: 'varchar', length: 20, default: 'published' })
  status!: string;

  @Column({ name: 'published_at', type: 'timestamptz', nullable: true })
  publishedAt!: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
