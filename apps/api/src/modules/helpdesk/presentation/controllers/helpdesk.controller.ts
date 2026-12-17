import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { HelpdeskService } from '../../application/services/helpdesk.service';
import {
  AddHelpdeskCommentDto,
  CreateHelpdeskTicketDto,
  ListHelpdeskTicketsQueryDto,
  UpdateHelpdeskTicketDto,
} from '../../application/dto/helpdesk.dto';
import {
  AuthenticatedUser,
  CurrentUser,
} from '../../../../core/decorators/current-user.decorator';
import { Roles } from '../../../../core/decorators/roles.decorator';
import { ok } from '../../../../shared/utils/response.util';

@ApiTags('Helpdesk')
@ApiBearerAuth()
@Controller('helpdesk')
export class HelpdeskController {
  constructor(private readonly helpdeskService: HelpdeskService) {}

  @Get('stats')
  @Roles('hr')
  async stats(@CurrentUser() user: AuthenticatedUser) {
    return ok(await this.helpdeskService.stats(user));
  }

  @Get('tickets')
  async list(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ListHelpdeskTicketsQueryDto,
  ) {
    return ok(await this.helpdeskService.list(user, query));
  }

  @Post('tickets')
  @HttpCode(201)
  async create(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: CreateHelpdeskTicketDto,
  ) {
    return ok(await this.helpdeskService.create(user, body), 'Ticket created.');
  }

  @Put('tickets/:id')
  async update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: UpdateHelpdeskTicketDto,
  ) {
    await this.helpdeskService.update(user, id, body);
    return ok(null, 'Ticket updated.');
  }

  @Post('tickets/:id/comments')
  async addComment(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: AddHelpdeskCommentDto,
  ) {
    return ok(
      await this.helpdeskService.addComment(user, id, body.comment),
      'Comment added.',
    );
  }
}
