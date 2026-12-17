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
  Res,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import {
  AuthenticatedUser,
  CurrentUser,
} from '../../../../core/decorators/current-user.decorator';
import { ok } from '../../../../shared/utils/response.util';
import { DailyWorkTasksService } from '../../application/services/daily-work-tasks.service';
import {
  CreateDailyWorkTaskDto,
  GetDailyWorkTasksQueryDto,
  UpdateDailyWorkTaskDto,
} from '../../application/dto/attendance-sheet.dto';

@ApiTags('Daily Work Tasks')
@ApiBearerAuth()
@Controller('attendance-sheet/tasks')
export class DailyWorkTasksController {
  constructor(private readonly tasksService: DailyWorkTasksService) {}

  @Get()
  async list(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: GetDailyWorkTasksQueryDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    const data = await this.tasksService.listTasks(user, query);
    if (query.download === '1' || query.download === 'true') {
      const { buffer, filename } = await this.tasksService.generateWorkbookBuffer(user, data, query);
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      );
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.send(buffer);
      return;
    }
    return ok(data, 'Daily work tasks fetched.');
  }

  @Post()
  @HttpCode(201)
  async create(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: CreateDailyWorkTaskDto,
  ) {
    const task = await this.tasksService.createTask(user, body);
    return ok(task, 'Daily work task created.');
  }

  @Put(':id')
  async update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: UpdateDailyWorkTaskDto,
  ) {
    const task = await this.tasksService.updateTask(user, id, body);
    return ok(task, 'Daily work task updated.');
  }

  @Delete(':id')
  async remove(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    await this.tasksService.deleteTask(user, id);
    return ok(null, 'Daily work task deleted.');
  }
}
