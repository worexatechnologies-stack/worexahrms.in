import { Injectable } from '@nestjs/common';
import { AuthenticatedUser } from '../../../../core/decorators/current-user.decorator';
import { AttendancePunchService } from './attendance-punch.service';
import { AttendanceBreaksService } from './attendance-breaks.service';

@Injectable()
export class AttendanceService {
  constructor(
    private readonly punchService: AttendancePunchService,
    private readonly breaksService: AttendanceBreaksService,
  ) {}

  getTodayForEmployee(user: AuthenticatedUser) {
    return this.punchService.getTodayForEmployee(user);
  }

  list(
    user: AuthenticatedUser,
    query: {
      page?: string;
      per_page?: string;
      date?: string;
      employee_id?: string;
    },
  ) {
    return this.punchService.list(user, query);
  }

  getWeeklyOverview(
    user: AuthenticatedUser,
    query: {
      date?: string;
      search?: string;
      department?: string;
      statuses?: string;
      page?: string;
      per_page?: string;
    },
  ) {
    return this.punchService.getWeeklyOverview(user, query);
  }

  getMonthlyExcel(
    user: AuthenticatedUser,
    query: { month?: string; date?: string; department?: string; search?: string },
  ) {
    return this.punchService.getMonthlyExcel(user, query);
  }

  updateSettings(user: AuthenticatedUser, data: Record<string, any>) {
    return this.punchService.updateSettings(user, data);
  }

  manualCreate(user: AuthenticatedUser, data: Record<string, any>) {
    return this.punchService.manualCreate(user, data);
  }

  manualUpdate(user: AuthenticatedUser, id: string, data: Record<string, any>) {
    return this.punchService.manualUpdate(user, id, data);
  }

  updateDailyTask(user: AuthenticatedUser, taskInput: string) {
    return this.punchService.updateDailyTask(user, taskInput);
  }

  checkin(user: AuthenticatedUser, body: Record<string, any>, ua: string) {
    return this.punchService.checkin(user, body, ua);
  }

  checkout(user: AuthenticatedUser) {
    return this.punchService.checkout(user);
  }

  startMeeting(user: AuthenticatedUser) {
    return this.breaksService.startMeeting(user);
  }

  endMeeting(user: AuthenticatedUser) {
    return this.breaksService.endMeeting(user);
  }

  startBreak(user: AuthenticatedUser, breakTypeInput = 'lunch') {
    return this.breaksService.startBreak(user, breakTypeInput);
  }

  endBreak(user: AuthenticatedUser) {
    return this.breaksService.endBreak(user);
  }

  requestBreak(
    user: AuthenticatedUser,
    body: { break_type?: string; requested_minutes?: number; reason?: string },
  ) {
    return this.breaksService.requestBreak(user, body);
  }

  requestMeeting(user: AuthenticatedUser) {
    return this.breaksService.requestMeeting(user);
  }

  requestCheckoutUndo(user: AuthenticatedUser) {
    return this.breaksService.requestCheckoutUndo(user);
  }

  requestEarlyCheckout(user: AuthenticatedUser, body: { reason?: string }) {
    return this.breaksService.requestEarlyCheckout(user, body);
  }

  extendBreak(
    user: AuthenticatedUser,
    body: {
      employee_id: string;
      extension_minutes: number;
      extension_reason?: string;
    },
  ) {
    return this.breaksService.extendBreak(user, body);
  }

  decideLateCheckin(
    user: AuthenticatedUser,
    notificationId: string,
    approve: boolean,
  ) {
    return this.breaksService.decideLateCheckin(user, notificationId, approve);
  }

  resetLateCheckinTokens(user: AuthenticatedUser, employeeId?: string) {
    return this.breaksService.resetLateCheckinTokens(user, employeeId);
  }

  setProductiveWorkTime(
    user: AuthenticatedUser,
    body: {
      employee_ids?: string[];
      employee_names?: string[];
      productive_hours?: number;
      productive_seconds?: number;
      date?: string;
    },
  ) {
    return this.punchService.setProductiveWorkTime(user, body);
  }

  approveBreak(
    user: AuthenticatedUser,
    body: {
      request_id: string;
      approved_minutes?: number;
      duration_minutes?: number;
    },
  ) {
    return this.breaksService.approveBreak(user, body);
  }

  approveAllBreaks(user: AuthenticatedUser, approvedMinutes?: number) {
    return this.breaksService.approveAllBreaks(user, approvedMinutes);
  }

  rejectBreak(user: AuthenticatedUser, requestId: string) {
    return this.breaksService.rejectBreak(user, requestId);
  }
}
