import { Module } from '@nestjs/common';
import { AttendanceController } from './presentation/controllers/attendance.controller';
import { AttendanceService } from './application/services/attendance.service';
import { AttendanceEngineService } from './application/services/attendance-engine.service';
import { AttendancePunchService } from './application/services/attendance-punch.service';
import { AttendanceBreaksService } from './application/services/attendance-breaks.service';

@Module({
  controllers: [AttendanceController],
  providers: [
    AttendanceEngineService,
    AttendancePunchService,
    AttendanceBreaksService,
    AttendanceService,
  ],
  exports: [AttendanceEngineService, AttendanceService],
})
export class AttendanceModule {}
