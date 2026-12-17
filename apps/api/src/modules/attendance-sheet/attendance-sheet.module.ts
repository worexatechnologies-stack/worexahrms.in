import { Module } from '@nestjs/common';
import { AttendanceModule } from '../attendance/attendance.module';
import { AttendanceSheetController } from './presentation/controllers/attendance-sheet.controller';
import { DailyWorkTasksController } from './presentation/controllers/daily-work-tasks.controller';
import { AttendanceSheetService } from './application/services/attendance-sheet.service';
import { DailyWorkTasksService } from './application/services/daily-work-tasks.service';

@Module({
  imports: [AttendanceModule],
  controllers: [AttendanceSheetController, DailyWorkTasksController],
  providers: [AttendanceSheetService, DailyWorkTasksService],
})
export class AttendanceSheetModule {}
