import { Module } from '@nestjs/common';
import { RecruitmentController } from './presentation/controllers/recruitment.controller';
import { RecruitmentService } from './application/services/recruitment.service';

@Module({
  controllers: [RecruitmentController],
  providers: [RecruitmentService],
})
export class RecruitmentModule {}
