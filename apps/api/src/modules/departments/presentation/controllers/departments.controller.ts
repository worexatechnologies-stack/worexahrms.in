import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { DepartmentsService } from '../../application/services/departments.service';
import { CreateDepartmentDto, UpdateDepartmentDto } from '../../application/dto/departments.dto';
import {
  AuthenticatedUser,
  CurrentUser,
} from '../../../../core/decorators/current-user.decorator';
import { Roles } from '../../../../core/decorators/roles.decorator';
import { ok } from '../../../../shared/utils/response.util';

@ApiTags('Departments')
@ApiBearerAuth()
@Controller('departments')
export class DepartmentsController {
  constructor(private readonly departmentsService: DepartmentsService) {}

  @Get()
  async list(@CurrentUser() user: AuthenticatedUser) {
    return ok(await this.departmentsService.list(user));
  }

  @Get('my-tl')
  async getMyTlContext(@CurrentUser() user: AuthenticatedUser) {
    return ok(await this.departmentsService.getMyTlContext(user));
  }

  @Get(':id')
  async getOne(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    return ok(await this.departmentsService.getOne(user, id));
  }

  @Post('seed')
  @Roles('hr')
  async seed(@CurrentUser() user: AuthenticatedUser) {
    return ok(
      await this.departmentsService.seed(user),
      'Sample departments created successfully.',
    );
  }

  @Post()
  @Roles('hr')
  @HttpCode(201)
  async create(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: CreateDepartmentDto,
  ) {
    return ok(await this.departmentsService.create(user, body), 'Department created.');
  }

  @Put(':id')
  @Roles('hr')
  async update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: UpdateDepartmentDto,
  ) {
    return ok(await this.departmentsService.update(user, id, body), 'Department updated.');
  }

  @Delete(':id')
  @Roles('hr')
  async remove(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    await this.departmentsService.remove(user, id);
    return ok(null, 'Department deleted.');
  }
}
