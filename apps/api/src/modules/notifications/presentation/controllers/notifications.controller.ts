import {
  BadRequestException,
  Controller,
  Delete,
  Get,
  Param,
  Put,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { NotificationsService } from '../../application/services/notifications.service';
import {
  ListNotificationsQueryDto,
  NotificationSummaryQueryDto,
  PurgeNotificationsQueryDto,
} from '../../application/dto/notifications.dto';
import {
  AuthenticatedUser,
  CurrentUser,
} from '../../../../core/decorators/current-user.decorator';
import { Roles } from '../../../../core/decorators/roles.decorator';
import { ok } from '../../../../shared/utils/response.util';

@ApiTags('Notifications')
@ApiBearerAuth()
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notificationsService: NotificationsService) {}

  @Get('summary')
  async summary(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: NotificationSummaryQueryDto,
  ) {
    return ok(await this.notificationsService.getSummary(user, query.after));
  }

  @Get()
  async list(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ListNotificationsQueryDto,
  ) {
    if (query.summary) {
      return ok(await this.notificationsService.getSummary(user, query.after));
    }
    return ok(await this.notificationsService.list(user, query.limit ?? 30));
  }

  @Put('read-all')
  async readAll(@CurrentUser() user: AuthenticatedUser) {
    await this.notificationsService.markAllRead(user);
    return ok(null, 'All notifications marked as read.');
  }

  @Put('mark-viewed/:type')
  @Roles('hr')
  async markViewed(
    @CurrentUser() user: AuthenticatedUser,
    @Param('type') type: string,
  ) {
    if (type !== 'leave' && type !== 'wfh') {
      throw new BadRequestException('Invalid view type.');
    }
    const res = await this.notificationsService.markTypeViewed(user, type);
    const label = type === 'leave' ? 'Leave' : 'Wfh';
    return ok(res, `${label} requests marked as viewed.`);
  }

  @Put(':id/read')
  async markRead(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    await this.notificationsService.markRead(user, id);
    return ok(null, 'Notification marked as read.');
  }

  @Delete('purge')
  @Roles('hr')
  async purge(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: PurgeNotificationsQueryDto,
  ) {
    const parsedDays = query.days ?? 30;
    const res = await this.notificationsService.purgeOld(user, parsedDays);
    return ok(
      res,
      `Purged notifications older than ${parsedDays} days.`,
    );
  }

  @Delete(':id')
  async dismissOne(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    await this.notificationsService.dismissOne(user, id);
    return ok(null, 'Notification cleared.');
  }

  @Delete()
  async clearAll(@CurrentUser() user: AuthenticatedUser) {
    await this.notificationsService.clearAll(user);
    return ok(null, 'Notifications cleared.');
  }
}
