import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { RecruitmentService } from '../../application/services/recruitment.service';
import {
  AddCandidateNoteDto,
  CreateCandidateDto,
  CreateJobDto,
  ListJobsQueryDto,
  UpdateCandidateDto,
  UpdateJobDto,
} from '../../application/dto/recruitment.dto';
import {
  AuthenticatedUser,
  CurrentUser,
} from '../../../../core/decorators/current-user.decorator';
import { Roles } from '../../../../core/decorators/roles.decorator';
import { ok } from '../../../../shared/utils/response.util';

@ApiTags('Recruitment')
@ApiBearerAuth()
@Controller('recruitment')
export class RecruitmentController {
  constructor(private readonly recruitmentService: RecruitmentService) {}

  @Get('stats')
  @Roles('hr')
  async stats(@CurrentUser() user: AuthenticatedUser) {
    return ok(await this.recruitmentService.getStats(user));
  }

  @Get('pipeline')
  @Roles('hr')
  async pipeline(@CurrentUser() user: AuthenticatedUser) {
    return ok(await this.recruitmentService.getPipeline(user));
  }

  @Post('candidates')
  @Roles('hr')
  @HttpCode(201)
  async addCandidate(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: CreateCandidateDto,
  ) {
    return ok(
      await this.recruitmentService.addCandidate(user, body),
      'Candidate added to the hiring pipeline.',
    );
  }

  @Put('candidates/:id')
  @Roles('hr')
  async updateCandidate(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: UpdateCandidateDto,
  ) {
    await this.recruitmentService.updateCandidate(user, id, body);
    return ok(null, 'Candidate stage updated.');
  }

  @Delete('candidates/:id')
  @Roles('hr')
  async deleteCandidate(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    await this.recruitmentService.deleteCandidate(user, id);
    return ok(null, 'Candidate removed from the pipeline.');
  }

  @Post('candidates/:id/notes')
  @Roles('hr')
  async addNote(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: AddCandidateNoteDto,
  ) {
    return ok(await this.recruitmentService.addNote(user, id, body.text), 'Note added.');
  }

  @Get('jobs')
  @Roles('hr')
  async listJobs(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ListJobsQueryDto,
  ) {
    return ok(await this.recruitmentService.listJobs(user, query));
  }

  @Post('jobs')
  @Roles('hr')
  @HttpCode(201)
  async createJob(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: CreateJobDto,
  ) {
    return ok(await this.recruitmentService.createJob(user, body), 'Job posting created.');
  }

  @Put('jobs/:id')
  @Roles('hr')
  async updateJob(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: UpdateJobDto,
  ) {
    await this.recruitmentService.updateJob(user, id, body);
    return ok(null, 'Job posting updated.');
  }

  @Delete('jobs/:id')
  @Roles('hr')
  async deleteJob(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    await this.recruitmentService.deleteJob(user, id);
    return ok(null, 'Job posting deleted.');
  }
}
