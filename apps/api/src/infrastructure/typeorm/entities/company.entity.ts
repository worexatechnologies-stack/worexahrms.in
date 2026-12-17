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
import { SuperAdminEntity } from './super-admin.entity';

@Entity({ name: 'companies' })
export class CompanyEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'legacy_mongo_id', type: 'varchar', length: 24, unique: true, nullable: true })
  legacyMongoId!: string | null;

  @Column({ type: 'varchar', length: 150 })
  name!: string;

  @Column({ type: 'varchar', length: 80, unique: true })
  slug!: string;

  @Column({ name: 'db_name', type: 'varchar', length: 80, unique: true })
  dbName!: string;

  @Index()
  @Column({ type: 'varchar', length: 30, default: 'active' })
  status!: string;

  @Column({ type: 'boolean', default: true })
  active!: boolean;

  @Column({ name: 'created_by_super_admin_id', type: 'uuid', nullable: true })
  createdBySuperAdminId!: string | null;

  @ManyToOne(() => SuperAdminEntity, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'created_by_super_admin_id' })
  createdBySuperAdmin?: SuperAdminEntity | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
