import { Module } from '@nestjs/common';
import { DepartmentsController } from './presentation/controllers/departments.controller';
import { TeamsController } from './presentation/controllers/teams.controller';
import { DepartmentsService } from './application/services/departments.service';
import { TeamsService } from './application/services/teams.service';

@Module({
  controllers: [DepartmentsController, TeamsController],
  providers: [DepartmentsService, TeamsService],
  exports: [DepartmentsService, TeamsService],
})
export class DepartmentsModule {}
