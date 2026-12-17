import { Module } from '@nestjs/common';
import { AttendanceModule } from '../attendance/attendance.module';
import { LeavesController } from './presentation/controllers/leaves.controller';
import { WfhController } from './presentation/controllers/wfh.controller';
import { LeavesService } from './application/services/leaves.service';
import { WfhService } from './application/services/wfh.service';

@Module({
  imports: [AttendanceModule],
  controllers: [LeavesController, WfhController],
  providers: [LeavesService, WfhService],
  exports: [LeavesService, WfhService],
})
export class LeaveManagementModule {}
