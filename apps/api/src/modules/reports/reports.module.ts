import { Module } from '@nestjs/common';
import { AttendanceModule } from '../attendance/attendance.module';
import { DashboardController } from './presentation/controllers/dashboard.controller';
import { ActivityLogsController } from './presentation/controllers/activity-logs.controller';
import { ApprovalsController } from './presentation/controllers/approvals.controller';
import { DashboardService } from './application/services/dashboard.service';
import { ActivityLogsService } from './application/services/activity-logs.service';
import { ApprovalsService } from './application/services/approvals.service';

@Module({
  imports: [AttendanceModule],
  controllers: [DashboardController, ActivityLogsController, ApprovalsController],
  providers: [DashboardService, ActivityLogsService, ApprovalsService],
})
export class ReportsModule {}
