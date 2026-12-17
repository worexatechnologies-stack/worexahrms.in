import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsIn, IsOptional } from 'class-validator';
import { CurrentUser, AuthenticatedUser } from '../../../../core/decorators/current-user.decorator';
import { Roles } from '../../../../core/decorators/roles.decorator';
import { ok } from '../../../../shared/utils/response.util';
import { DashboardService } from '../../application/services/dashboard.service';

export class DashboardQueryDto {
  @IsOptional()
  @IsIn(['day', 'today', 'week', 'month'])
  range?: 'day' | 'today' | 'week' | 'month';
}

@ApiTags('Dashboard')
@ApiBearerAuth()
@Controller('dashboard')
export class DashboardController {
  constructor(private readonly dashboardService: DashboardService) {}

  @Get()
  async getDashboard(@CurrentUser() user: AuthenticatedUser, @Query() query: DashboardQueryDto) {
    const range = query.range === 'today' ? 'day' : query.range || 'day';
    const data = await this.dashboardService.getDashboard(user, range);
    return ok(data, 'Dashboard data fetched.');
  }

  @Roles('ceo')
  @Get('ceo')
  async getCeoDashboard(@CurrentUser() user: AuthenticatedUser, @Query() query: DashboardQueryDto) {
    const range = query.range === 'today' ? 'day' : query.range || 'day';
    const data = await this.dashboardService.getCeoDashboard(user, range);
    return ok(data, 'CEO executive dashboard fetched.');
  }
}
