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
import { PerformanceService } from '../../application/services/performance.service';
import {
  CreateGoalDto,
  CreatePerformanceReviewDto,
  ListGoalsQueryDto,
  ListReviewsQueryDto,
  SubmitPerformanceReviewDto,
  UpdateGoalDto,
} from '../../application/dto/performance.dto';
import {
  AuthenticatedUser,
  CurrentUser,
} from '../../../../core/decorators/current-user.decorator';
import { Roles } from '../../../../core/decorators/roles.decorator';
import { ok } from '../../../../shared/utils/response.util';

@ApiTags('Performance')
@ApiBearerAuth()
@Controller('performance')
export class PerformanceController {
  constructor(private readonly performanceService: PerformanceService) {}

  @Get('stats')
  async stats(@CurrentUser() user: AuthenticatedUser) {
    return ok(await this.performanceService.getStats(user));
  }

  @Get('goals')
  async listGoals(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ListGoalsQueryDto,
  ) {
    return ok(await this.performanceService.listGoals(user, query));
  }

  @Post('goals')
  @HttpCode(201)
  async createGoal(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: CreateGoalDto,
  ) {
    return ok(await this.performanceService.createGoal(user, body), 'Goal created.');
  }

  @Put('goals/:id')
  async updateGoal(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: UpdateGoalDto,
  ) {
    await this.performanceService.updateGoal(user, id, body);
    return ok(null, 'Goal updated.');
  }

  @Delete('goals/:id')
  async deleteGoal(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    await this.performanceService.deleteGoal(user, id);
    return ok(null, 'Goal deleted.');
  }

  @Get('reviews')
  async listReviews(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ListReviewsQueryDto,
  ) {
    return ok(await this.performanceService.listReviews(user, query.cycle_id));
  }

  @Post('reviews')
  @Roles('hr')
  @HttpCode(201)
  async createReview(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: CreatePerformanceReviewDto,
  ) {
    return ok(await this.performanceService.createReview(user, body), 'Review created.');
  }

  @Post('reviews/submit')
  async submitReview(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: SubmitPerformanceReviewDto,
  ) {
    await this.performanceService.submitReview(user, body);
    return ok(null, 'Review submitted.');
  }
}
