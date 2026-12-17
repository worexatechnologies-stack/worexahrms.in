import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../../infrastructure/database/prisma.service';
import type { IEmployeeRepository } from '../../domain/interfaces/employee-repository.interface';

@Injectable()
export class PrismaEmployeeRepository implements IEmployeeRepository {
  constructor(private readonly prisma: PrismaService) {}

  findHierarchyProjection(companyId: string) {
    return this.prisma.employee.findMany({
      where: { companyId, status: { not: 'inactive' } },
      select: {
        id: true,
        name: true,
        designation: true,
        reportingManager: true,
      },
      orderBy: { name: 'asc' },
    });
  }
}
