import { Controller, Get, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Roles } from '../../../../core/decorators/roles.decorator';
import {
  AuthenticatedUser,
  CurrentUser,
} from '../../../../core/decorators/current-user.decorator';
import { ok } from '../../../../shared/utils/response.util';
import { ApprovalsService } from '../../application/services/approvals.service';

@ApiTags('Approvals')
@ApiBearerAuth()
@Roles('hr')
@Controller('approvals')
export class ApprovalsController {
  constructor(private readonly approvalsService: ApprovalsService) {}

  @Get('overdue')
  async getOverdue(@CurrentUser() user: AuthenticatedUser) {
    const data = await this.approvalsService.getOverdue(user);
    return ok(data, 'Overdue approval status fetched.');
  }

  @Post('overdue/unlock')
  async unlock(@CurrentUser() user: AuthenticatedUser) {
    const data = await this.approvalsService.unlockOverdue(user);
    return ok(data, 'Overdue approval check acknowledged.');
  }
}
