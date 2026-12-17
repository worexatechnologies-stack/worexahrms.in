import { Module } from '@nestjs/common';
import { HelpdeskController } from './presentation/controllers/helpdesk.controller';
import { HelpdeskService } from './application/services/helpdesk.service';

@Module({
  controllers: [HelpdeskController],
  providers: [HelpdeskService],
})
export class HelpdeskModule {}
