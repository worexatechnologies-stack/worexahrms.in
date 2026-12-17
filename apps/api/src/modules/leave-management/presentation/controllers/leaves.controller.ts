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
  CreateLeaveDto,
  DecideLeaveDto,
  LeavesService,
  ListLeavesQueryDto,
  UpdateLeavePolicyDto,
} from '../../application/services/leaves.service';
import {
  AuthenticatedUser,
  CurrentUser,
} from '../../../../core/decorators/current-user.decorator';
import { Roles } from '../../../../core/decorators/roles.decorator';
import { ok } from '../../../../shared/utils/response.util';

@ApiTags('Leaves')
@ApiBearerAuth()
@Controller('leaves')
export class LeavesController {
  constructor(private readonly leavesService: LeavesService) {}

  @Get('summary')
  async summary(
    @CurrentUser() user: AuthenticatedUser,
    @Query('year') year?: string,
  ) {
    return ok(await this.leavesService.getSummary(user, year));
  }

  @Get('policy')
  async getPolicy(@CurrentUser() user: AuthenticatedUser) {
    return ok(await this.leavesService.getLeavePolicy(user.companyId));
  }

  @Put('policy')
  @Roles('hr')
  async updatePolicy(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdateLeavePolicyDto,
  ) {
    return ok(
      await this.leavesService.updateLeavePolicy(user, dto),
      'Leave policy updated.',
    );
  }

  @Get()
  async list(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ListLeavesQueryDto,
  ) {
    return ok(await this.leavesService.list(user, query));
  }

  @Post()
  @HttpCode(201)
  async create(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateLeaveDto,
  ) {
    return ok(
      await this.leavesService.create(user, dto),
      'Leave request submitted.',
    );
  }

  @Delete(':id')
  async cancel(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    const res = await this.leavesService.cancel(user, id);
    return ok(
      res,
      res.already ? 'Leave request already cancelled.' : 'Leave request cancelled.',
    );
  }

  @Put(':id')
  @Roles('hr')
  async decide(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: DecideLeaveDto,
  ) {
    const res = await this.leavesService.decide(user, id, dto);
    return ok(
      null,
      res.already
        ? `Leave request already ${res.status}.`
        : `Leave request ${res.status}.`,
    );
  }
}
