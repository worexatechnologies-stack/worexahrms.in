import { Module } from '@nestjs/common';
import { HolidaysController } from './presentation/controllers/holidays.controller';
import { HolidaysService } from './application/services/holidays.service';

@Module({
  controllers: [HolidaysController],
  providers: [HolidaysService],
  exports: [HolidaysService],
})
export class HolidaysModule {}
