import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { TeamsService } from '../../application/services/teams.service';
import { CreateTeamDto, UpdateTeamDto } from '../../application/dto/departments.dto';
import {
  AuthenticatedUser,
  CurrentUser,
} from '../../../../core/decorators/current-user.decorator';
import { Roles } from '../../../../core/decorators/roles.decorator';
import { ok } from '../../../../shared/utils/response.util';

@ApiTags('Teams')
@ApiBearerAuth()
@Controller('teams')
export class TeamsController {
  constructor(private readonly teamsService: TeamsService) {}

  @Get()
  async list(@CurrentUser() user: AuthenticatedUser) {
    return ok(await this.teamsService.list(user));
  }

  @Get(':id')
  async getOne(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    return ok(await this.teamsService.getOne(user, id));
  }

  @Post('seed')
  @Roles('hr')
  async seed(@CurrentUser() user: AuthenticatedUser) {
    return ok(await this.teamsService.seed(user), 'Sample teams created successfully.');
  }

  @Post()
  @Roles('hr')
  @HttpCode(201)
  async create(@CurrentUser() user: AuthenticatedUser, @Body() body: CreateTeamDto) {
    return ok(await this.teamsService.create(user, body), 'Team created.');
  }

  @Put(':id')
  @Roles('hr')
  async update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: UpdateTeamDto,
  ) {
    return ok(await this.teamsService.update(user, id, body), 'Team updated.');
  }

  @Delete(':id')
  @Roles('hr')
  async remove(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    await this.teamsService.remove(user, id);
    return ok(null, 'Team deleted.');
  }
}
