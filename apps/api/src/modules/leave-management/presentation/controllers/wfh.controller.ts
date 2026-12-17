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
import {
  CreateWfhDto,
  DecideSleepModeDto,
  DecideWfhDto,
  ForceStopWfhDto,
  ListWfhQueryDto,
  RequestSleepModeDto,
  SubmitWfhStatusDto,
  WfhService,
} from '../../application/services/wfh.service';
import {
  AuthenticatedUser,
  CurrentUser,
} from '../../../../core/decorators/current-user.decorator';
import { Roles } from '../../../../core/decorators/roles.decorator';
import { ok } from '../../../../shared/utils/response.util';

@ApiTags('WFH')
@ApiBearerAuth()
@Controller('wfh')
export class WfhController {
  constructor(private readonly wfhService: WfhService) {}

  @Get('live-status')
  @Roles('hr', 'ceo')
  async liveStatus(@CurrentUser() user: AuthenticatedUser) {
    return ok(await this.wfhService.liveStatus(user));
  }

  @Get('my-status-today')
  async myStatusToday(@CurrentUser() user: AuthenticatedUser) {
    return ok(await this.wfhService.myStatusToday(user));
  }

  @Get()
  async list(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ListWfhQueryDto,
  ) {
    return ok(await this.wfhService.list(user, query));
  }

  @Post('submit-status')
  @HttpCode(201)
  async submitStatus(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: SubmitWfhStatusDto,
  ) {
    return ok(
      await this.wfhService.submitStatus(user, dto),
      'Status updated successfully.',
    );
  }

  @Post('force-stop')
  @Roles('hr')
  async forceStop(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: ForceStopWfhDto,
  ) {
    const res = await this.wfhService.forceStop(user, body);
    return ok(null, `WFH session for ${res.employee_name} has been force-stopped.`);
  }

  @Post('request-sleep-mode')
  async requestSleepMode(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: RequestSleepModeDto,
  ) {
    return ok(
      await this.wfhService.requestSleepMode(user, body.reason),
      'Sleep mode requested. HR has been notified.',
    );
  }

  @Post('decide-sleep-mode')
  @Roles('hr')
  async decideSleepMode(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: DecideSleepModeDto,
  ) {
    const res = await this.wfhService.decideSleepMode(user, body);
    return ok(null, res.message);
  }

  @Post('resume-sleep-mode')
  async resumeSleepMode(@CurrentUser() user: AuthenticatedUser) {
    const res = await this.wfhService.resumeSleepMode(user);
    return ok(res, res.message);
  }

  @Post()
  @HttpCode(201)
  async create(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateWfhDto,
  ) {
    return ok(
      await this.wfhService.create(user, dto),
      'Work from home request submitted.',
    );
  }

  @Delete(':id')
  async cancel(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    const res = await this.wfhService.cancel(user, id);
    return ok(
      res,
      res.already
        ? 'Work from home request already cancelled.'
        : 'Work from home request cancelled.',
    );
  }

  @Put(':id')
  @Roles('hr')
  async decide(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: DecideWfhDto,
  ) {
    const res = await this.wfhService.decide(user, id, dto);
    return ok(
      null,
      res.already
        ? `Work from home request already ${res.status}.`
        : `Work from home request ${res.status}.`,
    );
  }
}
