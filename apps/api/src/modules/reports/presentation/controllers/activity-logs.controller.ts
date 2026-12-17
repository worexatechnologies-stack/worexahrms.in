import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Roles } from '../../../../core/decorators/roles.decorator';
import { CurrentUser, AuthenticatedUser } from '../../../../core/decorators/current-user.decorator';
import { ok } from '../../../../shared/utils/response.util';
import { ActivityLogsService } from '../../application/services/activity-logs.service';
import { GetActivityLogsQueryDto } from '../../application/dto/activity-logs.dto';

@ApiTags('Activity Logs')
@ApiBearerAuth()
@Roles('hr')
@Controller('activity-logs')
export class ActivityLogsController {
  constructor(private readonly logsService: ActivityLogsService) {}

  @Get()
  async list(@CurrentUser() user: AuthenticatedUser, @Query() query: GetActivityLogsQueryDto) {
    const data = await this.logsService.getLogs(user, query);
    return ok(data, 'Activity logs fetched.');
  }
}
