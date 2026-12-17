import { Module } from '@nestjs/common';
import { PerformanceController } from './presentation/controllers/performance.controller';
import { PerformanceService } from './application/services/performance.service';

@Module({
  controllers: [PerformanceController],
  providers: [PerformanceService],
})
export class PerformanceModule {}
