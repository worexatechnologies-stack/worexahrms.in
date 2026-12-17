import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { CompanyEntity } from './company.entity';
import { PayrollEntity } from './payroll.entity';

@Entity({ name: 'payslips' })
@Index(['companyId', 'legacyMongoId'])
export class PayslipEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'company_id', type: 'uuid' })
  companyId!: string;

  @ManyToOne(() => CompanyEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'company_id' })
  company!: CompanyEntity;

  @Column({ name: 'payroll_id', type: 'uuid', unique: true })
  payrollId!: string;

  @OneToOne(() => PayrollEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'payroll_id' })
  payroll!: PayrollEntity;

  @Column({ name: 'legacy_mongo_id', type: 'varchar', length: 24, nullable: true })
  legacyMongoId!: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}
