'use client';

import { createApiMutation, createApiQuery } from '@/lib/query/hooksFactory';

// Auth & Preferences
export const useGetMeQuery = createApiQuery<void, any>({
  tag: 'Auth',
  buildRequest: () => ({ url: '/auth/me' }),
});

export const useUpdateSoundSettingMutation = createApiMutation<any, any>({
  buildRequest: (data) => ({ url: '/auth/me', method: 'PUT', data }),
});

export const useLoginMutation = createApiMutation<any, any>({
  buildRequest: (data) => ({ url: '/auth/login', method: 'POST', data }),
});

export const useLogoutMutation = createApiMutation<void, any>({
  buildRequest: () => ({ url: '/auth/logout', method: 'POST' }),
});

// Dashboard & Activity Logs
export const useGetDashboardQuery = createApiQuery<{ range?: string } | string | void, any>({
  tag: 'Dashboard',
  buildRequest: (arg) => {
    const rawRange =
      typeof arg === 'string'
        ? arg
        : arg && typeof arg === 'object'
          ? arg.range
          : undefined;
    const range = rawRange === 'today' ? 'day' : rawRange;
    return { url: '/dashboard', params: range ? { range } : {} };
  },
});

export const useGetCeoDashboardQuery = createApiQuery<{ range?: string } | string | void, any>({
  tag: 'Dashboard',
  tags: ['Dashboard', 'Employee', 'Attendance', 'Leave', 'Payroll', 'WFH'],
  buildRequest: (arg) => {
    const range =
      typeof arg === 'string'
        ? arg
        : arg && typeof arg === 'object'
          ? arg.range
          : undefined;
    return { url: '/dashboard/ceo', params: range ? { range } : {} };
  },
});

export const useGetActivityLogsQuery = createApiQuery<Record<string, any> | void, any>({
  tag: 'ActivityLogs',
  buildRequest: (params = {}) => ({ url: '/activity-logs', params: params || {} }),
});

// Overdue Approvals Lock
export const useGetOverdueApprovalsQuery = createApiQuery<void, any>({
  tag: 'Dashboard',
  buildRequest: () => ({ url: '/approvals/overdue' }),
});

export const useUnlockOverdueApprovalsMutation = createApiMutation<any, any>({
  buildRequest: (data = {}) => ({ url: '/approvals/overdue/unlock', method: 'POST', data }),
  invalidateTags: ['Dashboard'],
});

// Employees
export const useGetEmployeesQuery = createApiQuery<Record<string, any> | void, any>({
  tag: 'Employee',
  buildRequest: (params = {}) => ({ url: '/employees', params: params || {} }),
});

export const useGetEmployeeQuery = createApiQuery<string, any>({
  tag: 'Employee',
  buildRequest: (id) => ({ url: `/employees/${id}` }),
});

export const useGetEmployeeAttendanceQuery = createApiQuery<Record<string, any>, any>({
  tag: 'Attendance',
  buildRequest: (params) => ({ url: '/attendance', params }),
});

export const useGetEmployeeLeavesQuery = createApiQuery<Record<string, any>, any>({
  tag: 'Leave',
  buildRequest: (params) => ({ url: '/leaves', params }),
});

export const useGetEmployeeWFHQuery = createApiQuery<Record<string, any>, any>({
  tag: 'WFH',
  buildRequest: (params) => ({ url: '/wfh', params }),
});

export const useGetEmployeePayrollQuery = createApiQuery<Record<string, any>, any>({
  tag: 'Payroll',
  buildRequest: (params) => ({ url: '/payroll', params }),
});

export const useCreateEmployeeMutation = createApiMutation<any, any>({
  buildRequest: (data) => ({ url: '/employees', method: 'POST', data }),
  invalidateTags: ['Employee', 'Dashboard', 'Onboarding'],
});

export const useUpdateEmployeeMutation = createApiMutation<
  { id: string; data?: any; [k: string]: any },
  any
>({
  buildRequest: ({ id, data, ...rest }) => ({
    url: `/employees/${id}`,
    method: 'PUT',
    data: data ?? rest,
  }),
  invalidateTags: ['Employee', 'Dashboard', 'Onboarding'],
});

export const useUploadMyPhotoMutation = createApiMutation<
  { file?: File; formData?: FormData; id?: string },
  any
>({
  buildRequest: ({ formData, file, id }) => {
    const fd = formData || new FormData();
    if (file && !formData) fd.append('profile_image', file);
    return {
      url: '/employees/upload-photo',
      method: 'POST',
      params: id ? { id } : {},
      data: fd,
      headers: { 'Content-Type': 'multipart/form-data' },
    };
  },
  invalidateTags: ['Employee', 'Dashboard', 'Onboarding'],
});

export const useDeleteEmployeeMutation = createApiMutation<string, any>({
  buildRequest: (id) => ({ url: `/employees/${id}`, method: 'DELETE' }),
  invalidateTags: ['Employee', 'Dashboard', 'Onboarding'],
});

// Departments & Teams
export const useGetDepartmentsQuery = createApiQuery<void, any>({
  tag: 'Department',
  buildRequest: () => ({ url: '/departments' }),
});

export const useGetMyTlContextQuery = createApiQuery<void, any>({
  tag: 'Department',
  tags: ['Department', 'Employee', 'Team'],
  buildRequest: () => ({ url: '/departments/my-tl' }),
});

export const useSeedDepartmentsMutation = createApiMutation<void, any>({
  buildRequest: () => ({ url: '/departments/seed', method: 'POST', data: { _seed: true } }),
  invalidateTags: ['Department'],
});

export const useCreateDepartmentMutation = createApiMutation<any, any>({
  buildRequest: (data) => ({ url: '/departments', method: 'POST', data }),
  invalidateTags: ['Department', 'Dashboard'],
});

export const useUpdateDepartmentMutation = createApiMutation<
  { id: string; data?: any; [k: string]: any },
  any
>({
  buildRequest: ({ id, data, ...rest }) => ({
    url: `/departments/${id}`,
    method: 'PUT',
    data: data ?? rest,
  }),
  invalidateTags: ['Department', 'Dashboard'],
});

export const useDeleteDepartmentMutation = createApiMutation<string, any>({
  buildRequest: (id) => ({ url: `/departments/${id}`, method: 'DELETE' }),
  invalidateTags: ['Department', 'Dashboard'],
});

export const useGetTeamsQuery = createApiQuery<Record<string, any> | void, any>({
  tag: 'Team',
  buildRequest: (params = {}) => ({ url: '/teams', params: params || {} }),
});

export const useSeedTeamsMutation = createApiMutation<void, any>({
  buildRequest: () => ({ url: '/teams/seed', method: 'POST', data: { _seed: true } }),
  invalidateTags: ['Team'],
});

export const useCreateTeamMutation = createApiMutation<any, any>({
  buildRequest: (data) => ({ url: '/teams', method: 'POST', data }),
  invalidateTags: ['Team'],
});

export const useUpdateTeamMutation = createApiMutation<
  { id: string; data?: any; [k: string]: any },
  any
>({
  buildRequest: ({ id, data, ...rest }) => ({
    url: `/teams/${id}`,
    method: 'PUT',
    data: data ?? rest,
  }),
  invalidateTags: ['Team'],
});

export const useDeleteTeamMutation = createApiMutation<string, any>({
  buildRequest: (id) => ({ url: `/teams/${id}`, method: 'DELETE' }),
  invalidateTags: ['Team'],
});

// Attendance Sheet
export const useGetAttendanceSheetQuery = createApiQuery<Record<string, any> | void, any>({
  tag: 'AttendanceSheet',
  buildRequest: (params = {}) => ({ url: '/attendance-sheet', params: params || {} }),
});

export const useUpdateTaskStatusMutation = createApiMutation<
  { date: string; status: string },
  any
>({
  buildRequest: (data) => ({ url: '/attendance-sheet/task-status', method: 'PUT', data }),
  invalidateTags: ['AttendanceSheet', 'Attendance', 'Dashboard'],
});

export const useGetDailyTasksQuery = createApiQuery<Record<string, any> | void, any>({
  tag: 'AttendanceSheet',
  buildRequest: (params = {}) => ({ url: '/attendance-sheet/tasks', params: params || {} }),
});

export const useCreateDailyTaskMutation = createApiMutation<any, any>({
  buildRequest: (data) => ({ url: '/attendance-sheet/tasks', method: 'POST', data }),
  invalidateTags: ['AttendanceSheet', 'Attendance', 'Dashboard'],
});

export const useUpdateDailyTaskEntryMutation = createApiMutation<
  { id: string; data?: any; [k: string]: any },
  any
>({
  buildRequest: ({ id, data, ...rest }) => ({
    url: `/attendance-sheet/tasks/${id}`,
    method: 'PUT',
    data: data ?? rest,
  }),
  invalidateTags: ['AttendanceSheet', 'Attendance', 'Dashboard'],
});

export const useDeleteDailyTaskEntryMutation = createApiMutation<string, any>({
  buildRequest: (id) => ({ url: `/attendance-sheet/tasks/${id}`, method: 'DELETE' }),
  invalidateTags: ['AttendanceSheet', 'Attendance', 'Dashboard'],
});

// Attendance
export const useGetAttendanceQuery = createApiQuery<Record<string, any> | void, any>({
  tag: 'Attendance',
  buildRequest: (params = {}) => ({ url: '/attendance', params: params || {} }),
});

export const useGetWeeklyAttendanceOverviewQuery = createApiQuery<Record<string, any> | void, any>(
  {
    tag: 'Attendance',
    tags: ['Attendance', 'Leave', 'Employee'],
    buildRequest: (params = {}) => ({ url: '/attendance/weekly-overview', params: params || {} }),
  },
);

export const useGetAttendanceStatusTodayQuery = createApiQuery<void, any>({
  tag: 'Attendance',
  buildRequest: () => ({ url: '/attendance/today' }),
});

export const useGetAttendanceSettingsQuery = createApiQuery<void, any>({
  tag: 'Attendance',
  buildRequest: () => ({ url: '/attendance/settings' }),
});

export const useUpdateAttendanceSettingsMutation = createApiMutation<any, any>({
  buildRequest: (data) => ({ url: '/attendance/settings', method: 'PUT', data }),
  invalidateTags: ['Attendance', 'Dashboard'],
});

export const useCheckinMutation = createApiMutation<any, any>({
  buildRequest: (data = {}) => ({ url: '/attendance/checkin', method: 'POST', data }),
  invalidateTags: ['Attendance', 'Dashboard', 'AttendanceSheet'],
});

export const useCheckoutMutation = createApiMutation<any, any>({
  buildRequest: (data = {}) => ({ url: '/attendance/checkout', method: 'POST', data }),
  invalidateTags: ['Attendance', 'Dashboard', 'AttendanceSheet'],
});

export const useStartBreakMutation = createApiMutation<any, any>({
  buildRequest: (data) => ({ url: '/attendance/start-break', method: 'POST', data }),
  invalidateTags: ['Attendance', 'Dashboard'],
});

export const useEndBreakMutation = createApiMutation<void, any>({
  buildRequest: () => ({ url: '/attendance/end-break', method: 'POST' }),
  invalidateTags: ['Attendance', 'Dashboard'],
});

export const useStartMeetingMutation = createApiMutation<void, any>({
  buildRequest: () => ({ url: '/attendance/start-meeting', method: 'POST' }),
  invalidateTags: ['Attendance', 'Dashboard'],
});

export const useEndMeetingMutation = createApiMutation<void, any>({
  buildRequest: () => ({ url: '/attendance/end-meeting', method: 'POST' }),
  invalidateTags: ['Attendance', 'Dashboard'],
});

export const useRequestBreakMutation = createApiMutation<any, any>({
  buildRequest: (data) => ({ url: '/attendance/request-break', method: 'POST', data }),
  invalidateTags: ['Attendance', 'Dashboard', 'Notification'],
});

export const useRequestMeetingMutation = createApiMutation<any, any>({
  buildRequest: (data) => ({ url: '/attendance/request-meeting', method: 'POST', data }),
  invalidateTags: ['Attendance', 'Dashboard', 'Notification'],
});

export const useRequestEarlyCheckoutMutation = createApiMutation<{ reason: string }, any>({
  buildRequest: (data) => ({ url: '/attendance/request-early-checkout', method: 'POST', data }),
  invalidateTags: ['Attendance', 'Dashboard', 'Notification'],
});

export const useRequestCheckoutUndoMutation = createApiMutation<void, any>({
  buildRequest: () => ({ url: '/attendance/request-checkout-undo', method: 'POST' }),
  invalidateTags: ['Attendance', 'Dashboard', 'Notification'],
});

export const useExtendBreakMutation = createApiMutation<any, any>({
  buildRequest: (data) => ({ url: '/attendance/extend-break', method: 'POST', data }),
  invalidateTags: ['Attendance', 'Dashboard', 'Notification'],
});

export const useDecideBreakMutation = createApiMutation<
  { action?: string; approve?: boolean; request_id?: string; body?: Record<string, any>; [k: string]: any },
  any
>({
  buildRequest: ({ action, approve, body, ...rest }) => {
    const isApprove = action ? action === 'approve' : approve !== false;
    const payload =
      body && typeof body === 'object'
        ? { ...body, ...rest }
        : rest;
    return {
      url: isApprove ? '/attendance/approve-break' : '/attendance/reject-break',
      method: 'POST',
      data: payload,
    };
  },
  invalidateTags: ['Attendance', 'Dashboard', 'Notification'],
});

export const useDecideLateCheckinMutation = createApiMutation<
  { decision?: string; action?: string; notification_id?: string; notificationId?: string; [k: string]: any },
  any
>({
  buildRequest: ({ decision, action, notificationId, notification_id, ...rest }) => {
    const act = decision || action || 'approve';
    const resolvedId = notification_id || notificationId;
    return {
      url:
        act === 'reject'
          ? '/attendance/reject-late-checkin'
          : '/attendance/approve-late-checkin',
      method: 'POST',
      data: {
        ...rest,
        notification_id: resolvedId,
      },
    };
  },
  invalidateTags: ['Attendance', 'Dashboard', 'Notification'],
});

export const useResetLateCheckinTokensMutation = createApiMutation<
  { employee_id?: string } | void,
  any
>({
  buildRequest: (body) => ({
    url: '/attendance/reset-late-checkin-tokens',
    method: 'POST',
    data: body && typeof body === 'object' ? body : {},
  }),
  invalidateTags: ['Attendance', 'Dashboard', 'Notification'],
});

export const useManualCreateAttendanceMutation = createApiMutation<any, any>({
  buildRequest: (data) => ({ url: '/attendance', method: 'POST', data }),
  invalidateTags: ['Attendance', 'Dashboard', 'AttendanceSheet'],
});

export const useManualUpdateAttendanceMutation = createApiMutation<
  { id: string; data?: any; [k: string]: any },
  any
>({
  buildRequest: ({ id, data, ...rest }) => ({
    url: `/attendance/${id}`,
    method: 'PUT',
    data: data ?? rest,
  }),
  invalidateTags: ['Attendance', 'Dashboard', 'AttendanceSheet'],
});

export const useSetProductiveWorkTimeMutation = createApiMutation<
  {
    employee_ids?: string[];
    employee_names?: string[];
    productive_hours?: number;
    productive_seconds?: number;
    date?: string;
  },
  any
>({
  buildRequest: (data) => ({
    url: '/attendance/set-productive-time',
    method: 'POST',
    data,
  }),
  invalidateTags: ['Attendance', 'Dashboard', 'AttendanceSheet'],
});

export const useUpdateDailyTaskMutation = createApiMutation<
  { daily_task_update: string },
  any
>({
  buildRequest: (data) => ({ url: '/attendance/task-update', method: 'PUT', data }),
  invalidateTags: ['Attendance', 'Dashboard', 'AttendanceSheet'],
});

// Leaves
export const useGetLeavesQuery = createApiQuery<Record<string, any> | void, any>({
  tag: 'Leave',
  buildRequest: (params = {}) => ({ url: '/leaves', params: params || {} }),
});

export const useGetLeaveSummaryQuery = createApiQuery<{ year?: number } | void, any>({
  tag: 'Leave',
  tags: ['Leave', 'Holiday'],
  buildRequest: (params = {}) => ({ url: '/leaves/summary', params: params || {} }),
});

export const useGetLeavePolicyQuery = createApiQuery<void, any>({
  tag: 'Leave',
  buildRequest: () => ({ url: '/leaves/policy' }),
});

export const useUpdateLeavePolicyMutation = createApiMutation<
  { casual?: number; sick?: number; earned?: number; other?: number },
  any
>({
  buildRequest: (data) => ({ url: '/leaves/policy', method: 'PUT', data }),
  invalidateTags: ['Leave', 'Dashboard'],
});

export const useCreateLeaveMutation = createApiMutation<any, any>({
  buildRequest: (data) => ({ url: '/leaves', method: 'POST', data }),
  invalidateTags: ['Leave', 'Dashboard', 'Notification'],
});

export const useCancelLeaveMutation = createApiMutation<string, any>({
  buildRequest: (id) => ({ url: `/leaves/${id}`, method: 'DELETE' }),
  invalidateTags: ['Leave', 'Dashboard', 'Notification'],
});

export const useDecideLeaveMutation = createApiMutation<
  { id: string; status: string },
  any
>({
  buildRequest: ({ id, status }) => ({ url: `/leaves/${id}`, method: 'PUT', data: { status } }),
  invalidateTags: ['Leave', 'Dashboard', 'Notification'],
});

// WFH
export const useGetWFHRequestsQuery = createApiQuery<Record<string, any> | void, any>({
  tag: 'WFH',
  buildRequest: (params = {}) => ({ url: '/wfh', params: params || {} }),
});

export const useCreateWFHRequestMutation = createApiMutation<any, any>({
  buildRequest: (data) => ({ url: '/wfh', method: 'POST', data }),
  invalidateTags: ['WFH', 'Dashboard', 'Notification'],
});

export const useCancelWFHRequestMutation = createApiMutation<string, any>({
  buildRequest: (id) => ({ url: `/wfh/${id}`, method: 'DELETE' }),
  invalidateTags: ['WFH', 'Dashboard', 'Notification'],
});

export const useRequestSleepModeMutation = createApiMutation<{ reason: string }, any>({
  buildRequest: (data) => ({ url: '/wfh/request-sleep-mode', method: 'POST', data }),
  invalidateTags: ['WFH', 'Attendance', 'Dashboard', 'Notification'],
});

export const useResumeSleepModeMutation = createApiMutation<void, any>({
  buildRequest: () => ({ url: '/wfh/resume-sleep-mode', method: 'POST' }),
  invalidateTags: ['WFH', 'Attendance', 'Dashboard', 'Notification'],
});

export const useDecideWFHRequestMutation = createApiMutation<
  { id: string; status: string },
  any
>({
  buildRequest: ({ id, status }) => ({ url: `/wfh/${id}`, method: 'PUT', data: { status } }),
  invalidateTags: ['WFH', 'Dashboard', 'Notification'],
});

export const useGetWFHLiveStatusQuery = createApiQuery<void, any>({
  tag: 'WFH',
  buildRequest: () => ({ url: '/wfh/live-status' }),
});

export const useGetWFHMyStatusTodayQuery = createApiQuery<void, any>({
  tag: 'WFH',
  buildRequest: () => ({ url: '/wfh/my-status-today' }),
});

export const useSubmitWFHStatusMutation = createApiMutation<any, any>({
  buildRequest: (data) => ({ url: '/wfh/submit-status', method: 'POST', data }),
  invalidateTags: ['WFH', 'Dashboard'],
});

export const useForceStopWFHMutation = createApiMutation<any, any>({
  buildRequest: (data) => ({ url: '/wfh/force-stop', method: 'POST', data }),
  invalidateTags: ['WFH', 'Attendance', 'Dashboard'],
});

export const useDecideSleepModeMutation = createApiMutation<any, any>({
  buildRequest: (data) => ({ url: '/wfh/decide-sleep-mode', method: 'POST', data }),
  invalidateTags: ['WFH', 'Notification'],
});

// Payroll
export const useGetPayrollQuery = createApiQuery<Record<string, any> | void, any>({
  tag: 'Payroll',
  buildRequest: (params = {}) => ({ url: '/payroll', params: params || {} }),
});

export const useCheckMonthlyPayrollDueQuery = createApiQuery<Record<string, any> | void, any>({
  tag: 'Payroll',
  buildRequest: (params = {}) => ({ url: '/payroll/check-monthly-due', params: params || {} }),
});

export const useGeneratePayrollMutation = createApiMutation<any, any>({
  buildRequest: (data) => ({ url: '/payroll', method: 'POST', data }),
  invalidateTags: ['Payroll', 'Dashboard'],
});

export const useBulkGeneratePayrollMutation = createApiMutation<any, any>({
  buildRequest: (data) => ({ url: '/payroll/bulk-generate', method: 'POST', data }),
  invalidateTags: ['Payroll', 'Dashboard'],
});

export const useUpdatePayrollRecordMutation = createApiMutation<
  { id: string; data?: any; [k: string]: any },
  any
>({
  buildRequest: ({ id, data, ...rest }) => ({
    url: `/payroll/${id}`,
    method: 'PUT',
    data: data ?? rest,
  }),
  invalidateTags: ['Payroll', 'Dashboard'],
});

export const usePublishPayrollMutation = createApiMutation<
  { id?: string; [k: string]: any } | string,
  any
>({
  buildRequest: (arg) => {
    const id = typeof arg === 'string' ? arg : arg.id;
    return { url: `/payroll/${id}/publish`, method: 'POST', data: {} };
  },
  invalidateTags: ['Payroll', 'Dashboard', 'Notification'],
});

export const usePublishAllPayrollMutation = createApiMutation<any, any>({
  buildRequest: (data = {}) => ({ url: '/payroll/publish-all', method: 'POST', data }),
  invalidateTags: ['Payroll', 'Dashboard', 'Notification'],
});

export const useDeletePayrollMutation = createApiMutation<string, any>({
  buildRequest: (id) => ({ url: `/payroll/${id}`, method: 'DELETE' }),
  invalidateTags: ['Payroll', 'Dashboard'],
});

// Holidays
export const useGetHolidaysQuery = createApiQuery<Record<string, any> | void, any>({
  tag: 'Holiday',
  buildRequest: (params = {}) => ({ url: '/holidays', params: params || {} }),
});

export const useCreateHolidayMutation = createApiMutation<any, any>({
  buildRequest: (data) => ({ url: '/holidays', method: 'POST', data }),
  invalidateTags: ['Holiday', 'Dashboard'],
});

export const useUpdateHolidayMutation = createApiMutation<
  { id: string; data?: any; [k: string]: any },
  any
>({
  buildRequest: ({ id, data, ...rest }) => ({
    url: `/holidays/${id}`,
    method: 'PUT',
    data: data ?? rest,
  }),
  invalidateTags: ['Holiday', 'Dashboard'],
});

export const useDeleteHolidayMutation = createApiMutation<string, any>({
  buildRequest: (id) => ({ url: `/holidays/${id}`, method: 'DELETE' }),
  invalidateTags: ['Holiday', 'Dashboard'],
});

// Notifications
export const useGetNotificationsQuery = createApiQuery<Record<string, any> | void, any>({
  tag: 'Notification',
  buildRequest: (params = {}) => ({ url: '/notifications', params: params || {} }),
});

export const useGetNotificationSummaryQuery = createApiQuery<{ after?: string } | void, any>({
  tag: 'Notification',
  buildRequest: (arg) => ({
    url: '/notifications/summary',
    params: arg && typeof arg === 'object' && arg.after ? { after: arg.after } : {},
  }),
});

export const useReadNotificationMutation = createApiMutation<string | void, any>({
  buildRequest: (id) => ({
    url: id ? `/notifications/${id}/read` : '/notifications/read-all',
    method: 'PUT',
  }),
  invalidateTags: ['Notification'],
});

export const useMarkRequestTypeViewedMutation = createApiMutation<string, any>({
  buildRequest: (type) => ({ url: `/notifications/mark-viewed/${type}`, method: 'PUT' }),
  invalidateTags: ['Notification'],
});

export const useDeleteNotificationMutation = createApiMutation<string, any>({
  buildRequest: (id) => ({ url: `/notifications/${id}`, method: 'DELETE' }),
  invalidateTags: ['Notification'],
});

export const useClearAllNotificationsMutation = createApiMutation<void, any>({
  buildRequest: () => ({ url: '/notifications', method: 'DELETE' }),
  invalidateTags: ['Notification'],
});

// Recruitment
export const useGetRecruitmentsQuery = createApiQuery<any, any>({
  tag: 'Recruitment',
  buildRequest: () => ({ url: '/recruitment/pipeline' }),
});

export const useCreateRecruitmentMutation = createApiMutation<any, any>({
  buildRequest: (data) => ({ url: '/recruitment/candidates', method: 'POST', data }),
  invalidateTags: ['Recruitment'],
});

export const useUpdateRecruitmentMutation = createApiMutation<
  { id: string; data?: any; [k: string]: any },
  any
>({
  buildRequest: ({ id, data, ...rest }) => ({
    url: `/recruitment/candidates/${id}`,
    method: 'PUT',
    data: data ?? rest,
  }),
  invalidateTags: ['Recruitment'],
});

export const useDeleteRecruitmentMutation = createApiMutation<string, any>({
  buildRequest: (id) => ({ url: `/recruitment/candidates/${id}`, method: 'DELETE' }),
  invalidateTags: ['Recruitment'],
});

// Performance
export const useGetGoalStatsQuery = createApiQuery<void, any>({
  tag: 'Performance',
  buildRequest: () => ({ url: '/performance/stats' }),
});

export const useGetGoalsQuery = createApiQuery<any, any>({
  tag: 'Performance',
  buildRequest: (params = {}) => ({ url: '/performance/goals', params: params || {} }),
});

export const useCreateGoalMutation = createApiMutation<any, any>({
  buildRequest: (data) => ({ url: '/performance/goals', method: 'POST', data }),
  invalidateTags: ['Performance'],
});

export const useUpdateGoalMutation = createApiMutation<
  { id: string; data?: any; [k: string]: any },
  any
>({
  buildRequest: ({ id, data, ...rest }) => ({
    url: `/performance/goals/${id}`,
    method: 'PUT',
    data: data ?? rest,
  }),
  invalidateTags: ['Performance'],
});

export const useDeleteGoalMutation = createApiMutation<string, any>({
  buildRequest: (id) => ({ url: `/performance/goals/${id}`, method: 'DELETE' }),
  invalidateTags: ['Performance'],
});

// Onboarding Workflow (HR + ESS)
export const useGetOnboardingDashboardQuery = createApiQuery<void, any>({
  tag: 'Onboarding',
  tags: ['Onboarding', 'Employee', 'Recruitment'],
  buildRequest: () => ({ url: '/onboarding' }),
});

export const useInitiateOnboardingMutation = createApiMutation<any, any>({
  buildRequest: (data) => ({ url: '/onboarding/initiate', method: 'POST', data }),
  invalidateTags: ['Onboarding', 'Employee', 'Recruitment', 'Dashboard'],
});

export const useGenerateOnboardingInviteLinkMutation = createApiMutation<any, any>({
  buildRequest: (data = {}) => ({ url: '/onboarding/generate-invite-link', method: 'POST', data }),
  invalidateTags: ['Onboarding'],
});

export const useSendOnboardingInviteEmailMutation = createApiMutation<
  { id: string; email: string; setup_url?: string },
  any
>({
  buildRequest: ({ id, email, setup_url }) => ({
    url: `/onboarding/invites/${id}/send-email`,
    method: 'POST',
    data: { email, setup_url },
  }),
  invalidateTags: ['Onboarding'],
});

export const useGenerateOnboardingLinkMutation = createApiMutation<any, any>({
  buildRequest: (data) => ({ url: '/onboarding/generate-link', method: 'POST', data }),
  invalidateTags: ['Onboarding', 'Employee', 'Recruitment', 'Dashboard'],
});

export const useSendOnboardingLinkEmailMutation = createApiMutation<
  { id: string; email?: string; setup_url?: string },
  any
>({
  buildRequest: ({ id, email, setup_url }) => ({
    url: `/onboarding/${id}/send-link-email`,
    method: 'POST',
    data: { email, setup_url },
  }),
  invalidateTags: ['Onboarding'],
});

export const useResendOnboardingWelcomeMutation = createApiMutation<string, any>({
  buildRequest: (id) => ({ url: `/onboarding/${id}/resend-welcome`, method: 'POST' }),
  invalidateTags: ['Onboarding'],
});

export const useRejectOnboardingMutation = createApiMutation<{ id: string; data: any }, any>({
  buildRequest: ({ id, data }) => ({
    url: `/onboarding/${id}/reject`,
    method: 'POST',
    data,
  }),
  invalidateTags: ['Onboarding'],
});

export const useApproveOnboardingMutation = createApiMutation<{ id: string; data?: any }, any>({
  buildRequest: ({ id, data = {} }) => ({
    url: `/onboarding/${id}/approve`,
    method: 'POST',
    data,
  }),
  invalidateTags: ['Onboarding', 'Employee', 'Dashboard'],
});

export const useGetMyEssOnboardingQuery = createApiQuery<void, any>({
  tag: 'Onboarding',
  buildRequest: () => ({ url: '/onboarding/ess/me' }),
});

export const useSaveEssOnboardingDraftMutation = createApiMutation<any, any>({
  buildRequest: (data) => ({ url: '/onboarding/ess/draft', method: 'PUT', data }),
  invalidateTags: ['Onboarding'],
});

export const useUploadEssOnboardingDocumentMutation = createApiMutation<
  { docType: string; file: File },
  any
>({
  buildRequest: ({ docType, file }) => {
    const fd = new FormData();
    fd.append('doc_type', docType);
    fd.append('file', file);
    return {
      url: '/onboarding/ess/upload-document',
      method: 'POST',
      data: fd,
      headers: { 'Content-Type': 'multipart/form-data' },
    };
  },
  invalidateTags: ['Onboarding'],
});

export const useRemoveEssOnboardingDocumentMutation = createApiMutation<string, any>({
  buildRequest: (docId) => ({ url: `/onboarding/ess/documents/${docId}`, method: 'DELETE' }),
  invalidateTags: ['Onboarding'],
});

export const useSubmitEssOnboardingMutation = createApiMutation<any, any>({
  buildRequest: (data) => ({ url: '/onboarding/ess/submit', method: 'POST', data }),
  invalidateTags: ['Onboarding', 'Dashboard'],
});

export const useGetHrLettersQuery = createApiQuery<
  {
    template_type?: string;
    employee_id?: string;
    status?: string;
    search?: string;
    page?: number;
    per_page?: number;
  } | void,
  any
>({
  tag: 'Documents',
  buildRequest: (params) => ({
    url: '/documents/letters',
    params: params || undefined,
  }),
});

export const useCreateHrLetterMutation = createApiMutation<any, any>({
  buildRequest: (data) => ({ url: '/documents/letters', method: 'POST', data }),
  invalidateTags: ['Documents'],
});

export const useUpdateHrLetterMutation = createApiMutation<{ id: string; data: any }, any>({
  buildRequest: ({ id, data }) => ({ url: `/documents/letters/${id}`, method: 'PUT', data }),
  invalidateTags: ['Documents'],
});

export const useDeleteHrLetterMutation = createApiMutation<string, any>({
  buildRequest: (id) => ({ url: `/documents/letters/${id}`, method: 'DELETE' }),
  invalidateTags: ['Documents'],
});

// Assets & Handover Forms
export const useGetAssetHandoversQuery = createApiQuery<
  {
    employee_id?: string;
    status?: string;
    search?: string;
    page?: number;
    per_page?: number;
  } | void,
  any
>({
  tag: 'Assets',
  buildRequest: (params) => ({
    url: '/assets/handovers',
    params: params || undefined,
  }),
});

export const useGetMyAssetHandoversQuery = createApiQuery<void, any>({
  tag: 'Assets',
  buildRequest: () => ({
    url: '/assets/my-handovers',
  }),
});

export const useCreateAssetHandoverMutation = createApiMutation<any, any>({
  buildRequest: (data) => ({ url: '/assets/handovers', method: 'POST', data }),
  invalidateTags: ['Assets'],
});

export const useUpdateAssetHandoverMutation = createApiMutation<{ id: string; data: any }, any>({
  buildRequest: ({ id, data }) => ({ url: `/assets/handovers/${id}`, method: 'PUT', data }),
  invalidateTags: ['Assets'],
});

export const useDeleteAssetHandoverMutation = createApiMutation<string, any>({
  buildRequest: (id) => ({ url: `/assets/handovers/${id}`, method: 'DELETE' }),
  invalidateTags: ['Assets'],
});
