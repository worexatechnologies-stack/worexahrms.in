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
import { JobPostingEntity } from './job-posting.entity';

@Entity({ name: 'applicants' })
@Index(['companyId', 'stage'])
@Index(['companyId', 'jobId'])
export class ApplicantEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'company_id', type: 'uuid' })
  companyId!: string;

  @ManyToOne(() => CompanyEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'company_id' })
  company!: CompanyEntity;

  @Column({ name: 'job_id', type: 'uuid', nullable: true })
  jobId!: string | null;

  @ManyToOne(() => JobPostingEntity, { onDelete: 'CASCADE', nullable: true })
  @JoinColumn({ name: 'job_id' })
  job?: JobPostingEntity | null;

  @Column({ type: 'varchar', length: 150 })
  name!: string;

  @Column({ name: 'candidate_name', type: 'varchar', length: 150 })
  candidateName!: string;

  @Column({ type: 'varchar', length: 190, nullable: true })
  email!: string | null;

  @Column({ type: 'varchar', length: 50, nullable: true })
  phone!: string | null;

  @Column({ type: 'varchar', length: 150, nullable: true })
  position!: string | null;

  @Column({ type: 'varchar', length: 120, nullable: true })
  department!: string | null;

  @Column({ type: 'varchar', length: 80, default: 'Direct' })
  source!: string;

  @Column({ name: 'interview_date', type: 'varchar', length: 30, nullable: true })
  interviewDate!: string | null;

  @Column({ name: 'experience_years', type: 'double precision', nullable: true })
  experienceYears!: number | null;

  @Column({ type: 'varchar', length: 120, nullable: true })
  location!: string | null;

  @Column({ name: 'employment_type', type: 'varchar', length: 50, nullable: true })
  employmentType!: string | null;

  @Column({ name: 'recruiter_notes', type: 'text', nullable: true })
  recruiterNotes!: string | null;

  @Column({ name: 'resume_text', type: 'text', nullable: true })
  resumeText!: string | null;

  @Column({ name: 'cover_letter', type: 'text', nullable: true })
  coverLetter!: string | null;

  @Column({ type: 'varchar', length: 30, default: 'applied' })
  stage!: string;

  @Column({ type: 'int', default: 0 })
  rating!: number;

  @Column({ type: 'jsonb', nullable: true })
  notes!: unknown;

  @Column({ name: 'created_by', type: 'varchar', length: 64, nullable: true })
  createdBy!: string | null;

  @CreateDateColumn({ name: 'applied_at', type: 'timestamptz' })
  appliedAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
