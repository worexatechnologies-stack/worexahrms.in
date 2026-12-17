import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  CompanyEntity,
  CompanyRoleEntity,
  EmployeeEntity,
  PermissionEntity,
  UserEntity,
} from '../entities/index';

@Injectable()
export class TenantCompanyTypeormRepository {
  constructor(
    @InjectRepository(CompanyEntity)
    private readonly companies: Repository<CompanyEntity>,
    @InjectRepository(UserEntity)
    private readonly admins: Repository<UserEntity>,
    @InjectRepository(EmployeeEntity)
    private readonly employees: Repository<EmployeeEntity>,
    @InjectRepository(CompanyRoleEntity)
    private readonly roles: Repository<CompanyRoleEntity>,
    @InjectRepository(PermissionEntity)
    private readonly permissions: Repository<PermissionEntity>,
  ) {}

  listCompanies(): Promise<CompanyEntity[]> {
    return this.companies.find({ order: { createdAt: 'DESC' } });
  }

  findCompanyBySlug(slug: string): Promise<CompanyEntity | null> {
    return this.companies.findOne({ where: { slug: slug.trim().toLowerCase() } });
  }

  listCompanyAdmins(companyId: string): Promise<UserEntity[]> {
    return this.admins.find({
      where: { companyId },
      order: { createdAt: 'ASC' },
    });
  }

  listCompanyEmployees(companyId: string): Promise<EmployeeEntity[]> {
    return this.employees.find({
      where: { companyId },
      order: { createdAt: 'ASC' },
    });
  }

  listPermissions(): Promise<PermissionEntity[]> {
    return this.permissions.find({ order: { key: 'ASC' } });
  }

  listCompanyRoles(companyId: string): Promise<CompanyRoleEntity[]> {
    return this.roles.find({
      where: { companyId },
      order: { name: 'ASC' },
    });
  }
}
