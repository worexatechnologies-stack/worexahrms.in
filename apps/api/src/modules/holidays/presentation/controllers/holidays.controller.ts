import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Param,
  Post,
  Put,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CreateHolidayDto, HolidaysService, UpdateHolidayDto } from '../../application/services/holidays.service';
import {
  AuthenticatedUser,
  CurrentUser,
} from '../../../../core/decorators/current-user.decorator';
import { Roles } from '../../../../core/decorators/roles.decorator';
import { ok } from '../../../../shared/utils/response.util';

@ApiTags('Holidays')
@ApiBearerAuth()
@Controller('holidays')
export class HolidaysController {
  constructor(private readonly holidaysService: HolidaysService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  async list(@CurrentUser() user: AuthenticatedUser) {
    return ok(await this.holidaysService.list(user));
  }

  @Post()
  @Roles('hr')
  @HttpCode(201)
  async create(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateHolidayDto,
  ) {
    return ok(await this.holidaysService.create(user, dto), 'Holiday created.');
  }

  @Put(':id')
  @Roles('hr')
  async update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: UpdateHolidayDto,
  ) {
    await this.holidaysService.update(user, id, dto);
    return ok(null, 'Holiday updated.');
  }

  @Delete(':id')
  @Roles('hr')
  async remove(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    await this.holidaysService.remove(user, id);
    return ok(null, 'Holiday deleted.');
  }
}
