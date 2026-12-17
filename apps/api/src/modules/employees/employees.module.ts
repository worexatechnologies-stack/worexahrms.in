import { Module } from '@nestjs/common';
import { EmployeesController } from './presentation/controllers/employees.controller';
import { EmployeesService } from './application/services/employees.service';
import { EMPLOYEE_REPOSITORY } from './domain/interfaces/employee-repository.interface';
import { PrismaEmployeeRepository } from './infrastructure/persistence/prisma-employee.repository';

@Module({
  controllers: [EmployeesController],
  providers: [
    EmployeesService,
    {
      provide: EMPLOYEE_REPOSITORY,
      useClass: PrismaEmployeeRepository,
    },
  ],
  exports: [EmployeesService, EMPLOYEE_REPOSITORY],
})
export class EmployeesModule {}
