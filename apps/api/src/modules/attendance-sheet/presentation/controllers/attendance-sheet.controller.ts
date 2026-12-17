import { Body, Controller, Get, Put, Query, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { CurrentUser, AuthenticatedUser } from '../../../../core/decorators/current-user.decorator';
import { ok } from '../../../../shared/utils/response.util';
import { AttendanceSheetService } from '../../application/services/attendance-sheet.service';
import {
  GetAttendanceSheetQueryDto,
  UpdateTaskStatusDto,
} from '../../application/dto/attendance-sheet.dto';

@ApiTags('Attendance Sheet')
@ApiBearerAuth()
@Controller('attendance-sheet')
export class AttendanceSheetController {
  constructor(private readonly sheetService: AttendanceSheetService) {}

  @Get()
  async getSheet(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: GetAttendanceSheetQueryDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    const sheet = await this.sheetService.getSheet(user, query);
    if (query.download === '1' || query.download === 'true') {
      const { buffer, filename } = await this.sheetService.generateWorkbookBuffer(sheet);
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      );
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.send(buffer);
      return;
    }
    return ok(sheet, 'Attendance sheet fetched.');
  }

  @Put('task-status')
  async updateTaskStatus(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: UpdateTaskStatusDto,
  ) {
    const data = await this.sheetService.updateTaskStatus(user, body);
    return ok(data, 'Task status updated.');
  }
}
