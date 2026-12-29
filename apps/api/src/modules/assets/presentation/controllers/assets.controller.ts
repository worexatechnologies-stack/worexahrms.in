import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Roles } from '../../../../core/decorators/roles.decorator';
import {
  AuthenticatedUser,
  CurrentUser,
} from '../../../../core/decorators/current-user.decorator';
import { ok } from '../../../../shared/utils/response.util';
import {
  CreateAssetHandoverDto,
  ListAssetHandoversQueryDto,
  UpdateAssetHandoverDto,
} from '../../application/dto/assets.dto';
import { AssetsService } from '../../application/services/assets.service';

@ApiTags('Assets')
@ApiBearerAuth()
@Roles('hr')
@Controller('assets')
export class AssetsController {
  constructor(private readonly assetsService: AssetsService) {}

  @Get('my-handovers')
  @Roles('employee')
  async listMyHandovers(@CurrentUser() user: AuthenticatedUser) {
    return ok(
      await this.assetsService.listMyHandovers(user),
      'My asset handovers fetched.',
    );
  }

  @Get('my-handovers/:id')
  @Roles('employee')
  async getMyHandover(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    return ok(
      await this.assetsService.getMyHandover(user, id),
      'My asset handover fetched.',
    );
  }

  @Get('handovers')
  async listHandovers(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ListAssetHandoversQueryDto,
  ) {
    return ok(
      await this.assetsService.listHandovers(user, query),
      'Asset handovers fetched.',
    );
  }

  @Get('handovers/:id')
  async getHandover(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    return ok(
      await this.assetsService.getHandover(user, id),
      'Asset handover fetched.',
    );
  }

  @Post('handovers')
  async createHandover(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: CreateAssetHandoverDto,
  ) {
    return ok(
      await this.assetsService.createHandover(user, body),
      'Asset handover saved successfully.',
    );
  }

  @Put('handovers/:id')
  async updateHandover(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: UpdateAssetHandoverDto,
  ) {
    return ok(
      await this.assetsService.updateHandover(user, id, body),
      'Asset handover updated successfully.',
    );
  }

  @Delete('handovers/:id')
  async deleteHandover(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    return ok(
      await this.assetsService.deleteHandover(user, id),
      'Asset handover deleted successfully.',
    );
  }
}
