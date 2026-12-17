import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  Post,
  Put,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Request, Response } from 'express';
import { AttendanceService } from '../../application/services/attendance.service';
import { AttendanceEngineService } from '../../application/services/attendance-engine.service';
import {
  ApproveAllBreaksDto,
  ApproveBreakDto,
  AttendanceListQueryDto,
  CheckinDto,
  ExtendBreakDto,
  LateCheckinDecisionDto,
  ManualAttendanceDto,
  MonthlyExcelQueryDto,
  RejectBreakDto,
  RequestBreakDto,
  RequestEarlyCheckoutDto,
  ResetLateCheckinTokensDto,
  SetProductiveWorkTimeDto,
  StartBreakDto,
  UpdateAttendanceSettingsDto,
  UpdateDailyTaskDto,
  WeeklyOverviewQueryDto,
} from '../../application/dto/attendance.dto';
import {
  AuthenticatedUser,
  CurrentUser,
} from '../../../../core/decorators/current-user.decorator';
import { Roles } from '../../../../core/decorators/roles.decorator';
import { ok } from '../../../../shared/utils/response.util';

@ApiTags('Attendance')
@ApiBearerAuth()
@Controller('attendance')
export class AttendanceController {
  constructor(
    private readonly attendanceService: AttendanceService,
    private readonly engine: AttendanceEngineService,
  ) {}

  @Get('today')
  @Roles('employee')
  async today(@CurrentUser() user: AuthenticatedUser) {
    return ok(await this.attendanceService.getTodayForEmployee(user));
  }

  @Get('settings')
  @Header('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0')
  async getSettings(@CurrentUser() user: AuthenticatedUser) {
    return ok(await this.engine.getAttendanceSettings(user.companyId));
  }

  @Put('settings')
  @Roles('hr')
  async updateSettings(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: UpdateAttendanceSettingsDto,
  ) {
    return ok(
      await this.attendanceService.updateSettings(user, body),
      'Attendance settings saved. They apply to new break sessions immediately.',
    );
  }

  @Get()
  async list(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: AttendanceListQueryDto,
  ) {
    return ok(await this.attendanceService.list(user, query));
  }

  @Get('weekly-overview')
  @Roles('hr')
  async weeklyOverview(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: WeeklyOverviewQueryDto,
  ) {
    return ok(await this.attendanceService.getWeeklyOverview(user, query));
  }

  @Get('monthly-excel')
  @Roles('hr')
  async monthlyExcel(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: MonthlyExcelQueryDto,
    @Res() res: Response,
  ) {
    const { filename, buffer } = await this.attendanceService.getMonthlyExcel(user, query);
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Cache-Control', 'no-store');
    res.send(buffer);
  }

  @Put('task-update')
  @Roles('employee')
  async updateDailyTask(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: UpdateDailyTaskDto,
  ) {
    return ok(
      await this.attendanceService.updateDailyTask(user, body.daily_task_update || ''),
      'Daily task update saved.',
    );
  }

  @Post('checkin')
  @Roles('employee')
  @HttpCode(201)
  async checkin(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: CheckinDto,
    @Req() req: Request,
  ) {
    const ua = String(req.headers['user-agent'] || '');
    const res = await this.attendanceService.checkin(user, body, ua);
    return ok(res, (res as any).message || 'Checked in successfully.');
  }

  @Post('checkout')
  @Roles('employee')
  async checkout(@CurrentUser() user: AuthenticatedUser) {
    return ok(
      await this.attendanceService.checkout(user),
      'Checked out successfully.',
    );
  }

  @Post('start-meeting')
  @Roles('employee')
  async startMeeting(@CurrentUser() user: AuthenticatedUser) {
    return ok(
      await this.attendanceService.startMeeting(user),
      'Meeting started successfully.',
    );
  }

  @Post('end-meeting')
  @Roles('employee')
  async endMeeting(@CurrentUser() user: AuthenticatedUser) {
    return ok(
      await this.attendanceService.endMeeting(user),
      'Meeting ended successfully.',
    );
  }

  @Post('start-break')
  @Roles('employee')
  async startBreak(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: StartBreakDto,
  ) {
    const res = await this.attendanceService.startBreak(user, body.break_type);
    return ok(
      res,
      res.break_type === 'lunch'
        ? 'Lunch break started successfully.'
        : 'Evening break started successfully.',
    );
  }

  @Post('end-break')
  @Roles('employee')
  async endBreak(@CurrentUser() user: AuthenticatedUser) {
    const res = await this.attendanceService.endBreak(user);
    return ok(res.data, res.message);
  }

  @Post('request-break')
  @Roles('employee')
  @HttpCode(202)
  async requestBreak(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: RequestBreakDto,
  ) {
    const res = await this.attendanceService.requestBreak(user, body);
    return ok(
      { pending_approval: res.pending_approval, break_type: res.break_type },
      `${res.label} request sent to HR.`,
    );
  }

  @Post('request-meeting')
  @Roles('employee')
  @HttpCode(202)
  async requestMeeting(@CurrentUser() user: AuthenticatedUser) {
    return ok(
      await this.attendanceService.requestMeeting(user),
      'Meeting request sent to HR for approval.',
    );
  }

  @Post('request-checkout-undo')
  @Roles('employee')
  async requestCheckoutUndo(@CurrentUser() user: AuthenticatedUser) {
    await this.attendanceService.requestCheckoutUndo(user);
    return ok(null, 'Check-out undo request sent to HR.');
  }

  @Post('request-early-checkout')
  @Roles('employee')
  @HttpCode(202)
  async requestEarlyCheckout(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: RequestEarlyCheckoutDto,
  ) {
    return ok(
      await this.attendanceService.requestEarlyCheckout(user, body),
      'Early check-out approval request sent to HR.',
    );
  }

  @Post('extend-break')
  @Roles('hr')
  async extendBreak(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: ExtendBreakDto,
  ) {
    return ok(
      await this.attendanceService.extendBreak(user, body),
      'Break extended successfully.',
    );
  }

  @Post('approve-late-checkin')
  @Roles('hr')
  async approveLateCheckin(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: LateCheckinDecisionDto,
  ) {
    return ok(
      await this.attendanceService.decideLateCheckin(user, body.notification_id, true),
      'Late check-in approved.',
    );
  }

  @Post('reject-late-checkin')
  @Roles('hr')
  async rejectLateCheckin(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: LateCheckinDecisionDto,
  ) {
    await this.attendanceService.decideLateCheckin(user, body.notification_id, false);
    return ok(null, 'Late check-in rejected.');
  }

  @Post('reset-late-checkin-tokens')
  @Roles('hr')
  async resetLateCheckinTokens(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: ResetLateCheckinTokensDto,
  ) {
    const result = await this.attendanceService.resetLateCheckinTokens(
      user,
      body?.employee_id,
    );
    return ok(
      result,
      result.scope === 'employee'
        ? 'Employee clock-in approval tokens reset.'
        : 'All clock-in approval tokens reset.',
    );
  }

  @Post('set-productive-time')
  @Roles('hr')
  async setProductiveWorkTime(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: SetProductiveWorkTimeDto,
  ) {
    const result = await this.attendanceService.setProductiveWorkTime(user, body);
    return ok(result, 'Productive work time updated.');
  }

  @Post('approve-break')
  @Roles('hr')
  async approveBreak(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: ApproveBreakDto,
  ) {
    const msg = await this.attendanceService.approveBreak(user, body);
    return ok(null, msg);
  }

  @Post('approve-all-breaks')
  @Roles('hr')
  async approveAllBreaks(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: ApproveAllBreaksDto,
  ) {
    const res = await this.attendanceService.approveAllBreaks(user, body.approved_minutes);
    return ok(res, `${res.approved} break request(s) approved.`);
  }

  @Post('reject-break')
  @Roles('hr')
  async rejectBreak(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: RejectBreakDto,
  ) {
    await this.attendanceService.rejectBreak(user, body.request_id);
    return ok(null, 'Break request rejected.');
  }

  @Post()
  @Roles('hr')
  @HttpCode(201)
  async manualCreate(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: ManualAttendanceDto,
  ) {
    return ok(
      await this.attendanceService.manualCreate(user, body),
      'Attendance record saved.',
    );
  }

  @Put(':id')
  @Roles('hr')
  async manualUpdate(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: ManualAttendanceDto,
  ) {
    return ok(
      await this.attendanceService.manualUpdate(user, id, body),
      'Attendance updated.',
    );
  }
}
