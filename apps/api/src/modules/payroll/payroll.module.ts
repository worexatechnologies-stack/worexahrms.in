import { Module } from '@nestjs/common';
import { PayrollController } from './presentation/controllers/payroll.controller';
import { PayrollService } from './application/services/payroll.service';
import { PAYROLL_REPOSITORY } from './domain/interfaces/payroll-repository.interface';
import { PrismaPayrollRepository } from './infrastructure/persistence/prisma-payroll.repository';

@Module({
  controllers: [PayrollController],
  providers: [
    PayrollService,
    {
      provide: PAYROLL_REPOSITORY,
      useClass: PrismaPayrollRepository,
    },
  ],
  exports: [PayrollService],
})
export class PayrollModule {}
