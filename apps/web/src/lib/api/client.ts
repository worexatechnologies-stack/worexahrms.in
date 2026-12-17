import axios, { AxiosInstance } from 'axios';

export const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || '/api/v1';

/** Resolves an employee/user media or avatar path against the API base URL. */
export function resolveAvatarUrl(path?: string | null): string {
  if (!path) return '';
  const trimmed = String(path).trim();
  if (!trimmed) return '';
  if (/^(https?:|blob:)/i.test(trimmed)) return trimmed;
  if (/^data:image\/(png|jpe?g|gif|webp);base64,/i.test(trimmed)) return trimmed;
  if (/^data:/i.test(trimmed)) return '';
  const cleanPath = trimmed.replace(/^\/+/, '');
  const cleanBase = String(API_BASE_URL || '/api/v1').replace(/\/+$/, '');
  if (cleanPath.startsWith('api/v1/')) return `/${cleanPath}`;
  if (cleanPath.startsWith('api/')) return `/${cleanPath.replace(/^api\//, 'api/v1/')}`;
  return `${cleanBase}/${cleanPath}`;
}

const api: AxiosInstance = axios.create({
  baseURL: API_BASE_URL,
  timeout: 30000,
  withCredentials: true,
  headers: {
    'Content-Type': 'application/json',
    'X-Requested-With': 'XMLHttpRequest',
  },
});

function readCookie(name: string): string | null {
  if (typeof document === 'undefined') return null;
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = document.cookie.match(new RegExp(`(?:^|;\\s*)${escaped}=([^;]+)`));
  return match ? decodeURIComponent(match[1]) : null;
}

function clearClientAuthCookies(): void {
  if (typeof document === 'undefined') return;
  document.cookie = 'hrms_csrf_token=; Path=/; Max-Age=0; SameSite=Lax';
  document.cookie = 'hrms_token_exp=; Path=/; Max-Age=0; SameSite=Lax';
}

export function hasCsrfSessionCookie(): boolean {
  return Boolean(readCookie('hrms_csrf_token'));
}

export function isAccessTokenExpiringSoon(bufferMs = 90_000): boolean {
  if (!hasCsrfSessionCookie()) return false;
  const rawExp = readCookie('hrms_token_exp');
  if (!rawExp) return true;
  const expMs = Number(rawExp);
  if (!Number.isFinite(expMs)) return true;
  return Date.now() + bufferMs >= expMs;
}

function isPublicAuthUrl(url: string): boolean {
  return (
    url.includes('/auth/login') ||
    url.includes('/auth/refresh') ||
    url.includes('/auth/logout') ||
    url.includes('/auth/forgot-password') ||
    url.includes('/auth/reset-password') ||
    url.includes('/auth/set-password') ||
    url.includes('/auth/google')
  );
}

function dispatchUnauthorized(url: string): void {
  if (typeof window === 'undefined') return;
  const isAuthCheck = url.includes('/auth/me') || url.includes('/auth/login');
  const isPublicLogin =
    window.location.pathname === '/login' ||
    window.location.pathname.startsWith('/set-password');
  if (!isAuthCheck && !isPublicLogin) {
    try {
      window.dispatchEvent(new CustomEvent('hrms:unauthorized'));
    } catch {}
  }
}

let refreshInFlight: Promise<boolean> | null = null;
let refreshBackoffUntilMs = 0;
let refreshFailureStreak = 0;

function resetRefreshBackoff(): void {
  refreshBackoffUntilMs = 0;
  refreshFailureStreak = 0;
}

function noteTransientRefreshFailure(): void {
  refreshFailureStreak = Math.min(refreshFailureStreak + 1, 4);
  const delayMs = Math.min(30_000, 5_000 * 2 ** (refreshFailureStreak - 1));
  refreshBackoffUntilMs = Date.now() + delayMs;
}

async function attemptSilentRefresh(bufferMs = 90_000, force = false): Promise<boolean> {
  if (!hasCsrfSessionCookie()) return false;
  if (!force && !isAccessTokenExpiringSoon(bufferMs)) return true;
  if (Date.now() < refreshBackoffUntilMs) return false;

  if (!refreshInFlight) {
    const rawExpBefore = readCookie('hrms_token_exp');
    const executeRefresh = async (): Promise<boolean> => {
      if (!hasCsrfSessionCookie()) return false;
      if (Date.now() < refreshBackoffUntilMs) return false;
      const rawExpNow = readCookie('hrms_token_exp');
      if (rawExpNow && rawExpNow !== rawExpBefore) {
        resetRefreshBackoff();
        return true;
      }
      if (!force && !isAccessTokenExpiringSoon(bufferMs)) {
        return true;
      }
      try {
        await api.post('/auth/refresh');
        resetRefreshBackoff();
        return true;
      } catch (err: unknown) {
        const status = (err as { response?: { status?: number } })?.response?.status;
        if (status === 401 || status === 403) {
          resetRefreshBackoff();
          clearClientAuthCookies();
        } else if (!status || status === 502 || status === 503 || status === 504) {
          noteTransientRefreshFailure();
        }
        return false;
      }
    };

    const runWithCrossTabLock = async (): Promise<boolean> => {
      if (typeof navigator !== 'undefined' && navigator.locks?.request) {
        return Boolean(await navigator.locks.request('hrms_auth_refresh_lock', executeRefresh));
      }
      return executeRefresh();
    };

    const inFlight = runWithCrossTabLock().finally(() => {
      refreshInFlight = null;
    });
    refreshInFlight = inFlight;
    return inFlight;
  }
  return refreshInFlight;
}

export async function ensureFreshSession(bufferMs = 120_000): Promise<boolean> {
  if (typeof window === 'undefined' || !hasCsrfSessionCookie()) return false;
  if (!isAccessTokenExpiringSoon(bufferMs)) return true;
  return attemptSilentRefresh(bufferMs, false);
}

api.interceptors.request.use(async (config) => {
  if (typeof window !== 'undefined') {
    const url = String(config.url || '');
    if (!isPublicAuthUrl(url) && hasCsrfSessionCookie() && isAccessTokenExpiringSoon(90_000)) {
      const refreshed = await attemptSilentRefresh(90_000, false);
      if (!refreshed && !hasCsrfSessionCookie()) {
        dispatchUnauthorized(url);
        const authError = Object.assign(new Error('Session expired'), {
          config,
          isAxiosError: true,
          response: {
            status: 401,
            statusText: 'Unauthorized',
            data: { success: false, message: 'Session expired. Please log in again.' },
            headers: {},
            config,
          },
        });
        return Promise.reject(authError);
      }
    }

    const csrfToken = readCookie('hrms_csrf_token');
    if (csrfToken && config.headers) {
      config.headers['X-CSRF-Token'] = csrfToken;
    }
  }
  if (typeof FormData !== 'undefined' && config.data instanceof FormData && config.headers) {
    delete config.headers['Content-Type'];
  }
  return config;
});

api.interceptors.response.use(
  (response) => {
    resetRefreshBackoff();
    return response;
  },
  async (error) => {
    const status = error.response?.status;
    const originalConfig = error.config as (typeof error.config & { _retriedAfterRefresh?: boolean }) | undefined;
    if (status === 401 && typeof window !== 'undefined') {
      const url = String(originalConfig?.url || '');
      if (!isPublicAuthUrl(url) && originalConfig && !originalConfig._retriedAfterRefresh) {
        originalConfig._retriedAfterRefresh = true;
        const refreshed = await attemptSilentRefresh(90_000, true);
        if (refreshed) {
          return api.request(originalConfig);
        }
      }

      dispatchUnauthorized(url);
    } else if (status === 429 && typeof window !== 'undefined') {
      const retryHeader = error.response?.headers?.['retry-after'];
      const retryAfterSeconds = Number(retryHeader) > 0 ? Number(retryHeader) : undefined;
      const serverMessage = error.response?.data?.message;
      const friendlyMessage =
        typeof serverMessage === 'string' && serverMessage.trim()
          ? serverMessage
          : retryAfterSeconds
            ? `Too many requests. Please wait ${retryAfterSeconds} seconds and try again.`
            : 'Too many requests. Please slow down and try again shortly.';
      error.message = friendlyMessage;
      try {
        window.dispatchEvent(
          new CustomEvent('hrms:rate-limited', {
            detail: {
              retryAfterSeconds: retryAfterSeconds ?? null,
              message: friendlyMessage,
              url: String(error.config?.url || ''),
            },
          }),
        );
      } catch {}
    }
    return Promise.reject(error);
  },
);

export const authAPI = {
  login: (data: any) => api.post('/auth/login', data),
  logout: () => api.post('/auth/logout'),
  me: () => api.get('/auth/me'),
  refresh: () => api.post('/auth/refresh'),
  updatePreferences: (data: any) => api.put('/auth/me', data),
  changePassword: (data: any) => api.post('/auth/change-password', data),
  requestPasswordResetOtp: (email: string) =>
    api.post('/auth/forgot-password/request-otp', { email }),
  verifyPasswordResetOtp: (email: string, otp: string) =>
    api.post('/auth/forgot-password/verify-otp', { email, otp }),
  resetPasswordWithToken: (data: {
    email: string;
    reset_token: string;
    new_password: string;
  }) => api.post('/auth/forgot-password/reset-password', data),
};

export const dashboardAPI = {
  get: (range = 'day') => api.get('/dashboard', { params: { range } }),
};

export const employeesAPI = {
  list: (params: Record<string, any> = {}) => api.get('/employees', { params }),
  get: (id: string) => api.get(`/employees/${id}`),
  create: (data: any) => api.post('/employees', data),
  update: (id: string, data: any) => api.put(`/employees/${id}`, data),
  delete: (id: string) => api.delete(`/employees/${id}`),
  resetPassword: (id: string, newPassword: string) =>
    api.put(`/employees/${id}`, { password: newPassword }),
  uploadPhoto: (formData: FormData, employeeId?: string) =>
    api.post('/employees/upload-photo', formData, {
      params: employeeId ? { id: employeeId } : {},
      headers: { 'Content-Type': 'multipart/form-data' },
    }),
};

export const departmentsAPI = {
  list: () => api.get('/departments'),
  create: (data: any) => api.post('/departments', data),
  update: (id: string, data: any) => api.put(`/departments/${id}`, data),
  delete: (id: string) => api.delete(`/departments/${id}`),
  seed: () => api.post('/departments/seed', {}),
};

export const teamsAPI = {
  list: (params: Record<string, any> = {}) => api.get('/teams', { params }),
  create: (data: any) => api.post('/teams', data),
  update: (id: string, data: any) => api.put(`/teams/${id}`, data),
  delete: (id: string) => api.delete(`/teams/${id}`),
  seed: () => api.post('/teams/seed', {}),
};

export const attendanceAPI = {
  list: (params: Record<string, any> = {}) => api.get('/attendance', { params }),
  today: () => api.get('/attendance/today'),
  getSettings: () => api.get('/attendance/settings'),
  updateSettings: (data: any) => api.put('/attendance/settings', data),
  checkin: (data: any = {}) => api.post('/attendance/checkin', data),
  checkout: (data: any = {}) => api.post('/attendance/checkout', data),
  manual: (data: any) => api.post('/attendance', data),
  updateRecord: (id: string, data: any) => api.put(`/attendance/${id}`, data),
  updateDailyTask: (dailyTaskUpdate: string) =>
    api.put('/attendance/task-update', { daily_task_update: dailyTaskUpdate }),
  startBreak: (breakType: string) =>
    api.post('/attendance/start-break', { break_type: breakType }),
  endBreak: () => api.post('/attendance/end-break'),
  requestBreak: (data: any) => api.post('/attendance/request-break', data),
  approveBreak: (data: any) => api.post('/attendance/approve-break', data),
  rejectBreak: (data: any) => api.post('/attendance/reject-break', data),
  startMeeting: () => api.post('/attendance/start-meeting'),
  endMeeting: () => api.post('/attendance/end-meeting'),
  requestMeeting: (data: any) => api.post('/attendance/request-meeting', data),
  extendBreak: (data: any) => api.post('/attendance/extend-break', data),
  approveLateCheckin: (data: any) => api.post('/attendance/approve-late-checkin', data),
  rejectLateCheckin: (data: any) => api.post('/attendance/reject-late-checkin', data),
};

export const attendanceSheetAPI = {
  get: (params: Record<string, any> = {}) => api.get('/attendance-sheet', { params }),
  download: (params: Record<string, any> = {}) =>
    api.get('/attendance-sheet', { params: { ...params, download: '1' }, responseType: 'blob' }),
  updateTaskStatus: (date: string, status: 'pending' | 'completed') =>
    api.put('/attendance-sheet/task-status', { date, status }),
};

export const leavesAPI = {
  list: (params: Record<string, any> = {}) => api.get('/leaves', { params }),
  create: (data: any) => api.post('/leaves', data),
  decide: (id: string, status: string) => api.put(`/leaves/${id}`, { status }),
};

export const wfhAPI = {
  list: (params: Record<string, any> = {}) => api.get('/wfh', { params }),
  create: (data: any) => api.post('/wfh', data),
  cancel: (id: string) => api.delete(`/wfh/${id}`),
  updateStatus: (id: string, status: string) => api.put(`/wfh/${id}`, { status }),
  liveStatus: () => api.get('/wfh/live-status'),
  myStatusToday: () => api.get('/wfh/my-status-today'),
  submitStatus: (data: any) => api.post('/wfh/submit-status', data),
  forceStop: (data: any) => api.post('/wfh/force-stop', data),
  requestSleepMode: (data: any) => api.post('/wfh/request-sleep-mode', data),
  resumeSleepMode: () => api.post('/wfh/resume-sleep-mode'),
  decideSleepMode: (data: any) => api.post('/wfh/decide-sleep-mode', data),
};

export const payrollAPI = {
  list: (params: Record<string, any> = {}) => api.get('/payroll', { params }),
  checkDue: (params: Record<string, any> = {}) =>
    api.get('/payroll/check-monthly-due', { params }),
  generate: (data: any) => api.post('/payroll', data),
  bulkGenerate: (data: any) => api.post('/payroll/bulk-generate', data),
  publish: (id: string) => api.post(`/payroll/${id}/publish`),
  publishAll: (data: any) => api.post('/payroll/publish-all', data),
  update: (id: string, data: any) => api.put(`/payroll/${id}`, data),
  delete: (id: string) => api.delete(`/payroll/${id}`),
  getPayslipHtmlUrl: (id: string) => `${API_BASE_URL}/payslips/${id}/html`,
  getPayslipHtml: (id: string) => api.get(`/payslips/${id}/html`, { responseType: 'text' }),
};

export const holidaysAPI = {
  list: (params: Record<string, any> = {}) => api.get('/holidays', { params }),
  create: (data: any) => api.post('/holidays', data),
  update: (id: string, data: any) => api.put(`/holidays/${id}`, data),
  delete: (id: string) => api.delete(`/holidays/${id}`),
};

export const notificationsAPI = {
  summary: (after?: string) =>
    api.get('/notifications/summary', { params: after ? { after } : {} }),
  list: (params: Record<string, any> = {}) => api.get('/notifications', { params }),
  markAllRead: () => api.put('/notifications/read-all'),
  markRead: (id: string) => api.put(`/notifications/${id}/read`),
  markViewed: (type: string) => api.put(`/notifications/mark-viewed/${type}`),
  clear: (id?: string) => (id ? api.delete(`/notifications/${id}`) : api.delete('/notifications')),
};

export const recruitmentAPI = {
  stats: () => api.get('/recruitment/stats'),
  pipeline: () => api.get('/recruitment/pipeline'),
  createCandidate: (data: any) => api.post('/recruitment/candidates', data),
  updateCandidate: (id: string, data: any) => api.put(`/recruitment/candidates/${id}`, data),
  deleteCandidate: (id: string) => api.delete(`/recruitment/candidates/${id}`),
  listJobs: () => api.get('/recruitment/jobs'),
  createJob: (data: any) => api.post('/recruitment/jobs', data),
  updateJob: (id: string, data: any) => api.put(`/recruitment/jobs/${id}`, data),
  deleteJob: (id: string) => api.delete(`/recruitment/jobs/${id}`),
};

export const performanceAPI = {
  stats: () => api.get('/performance/stats'),
  listGoals: (params?: any) => api.get('/performance/goals', { params }),
  createGoal: (data: any) => api.post('/performance/goals', data),
  updateGoal: (id: string, data: any) => api.put(`/performance/goals/${id}`, data),
  deleteGoal: (id: string) => api.delete(`/performance/goals/${id}`),
  listReviews: (params?: any) => api.get('/performance/reviews', { params }),
  createReview: (data: any) => api.post('/performance/reviews', data),
  submitReview: (data: any) => api.post('/performance/reviews/submit', data),
};

export const helpdeskAPI = {
  stats: () => api.get('/helpdesk/stats'),
  listTickets: (params?: any) => api.get('/helpdesk/tickets', { params }),
  createTicket: (data: any) => api.post('/helpdesk/tickets', data),
  updateTicket: (id: string, data: any) => api.put(`/helpdesk/tickets/${id}`, data),
  addComment: (id: string, comment: string) =>
    api.post(`/helpdesk/tickets/${id}/comments`, { comment }),
};

export const activityLogsAPI = {
  list: (params: Record<string, any> = {}) => api.get('/activity-logs', { params }),
};

export const approvalsAPI = {
  getOverdue: () => api.get('/approvals/overdue'),
  unlock: () => api.post('/approvals/overdue/unlock'),
};

export const onboardingAPI = {
  validateSetupToken: (token: string) =>
    api.get('/onboarding/setup-token', { params: { token } }),
  completePasswordSetup: (data: { token: string; password: string }) =>
    api.post('/onboarding/complete-password-setup', data),
  validateInviteToken: (token: string) =>
    api.get('/onboarding/invite', { params: { token } }),
  claimInvite: (data: FormData | Record<string, any>) =>
    api.post('/onboarding/claim-invite', data, {
      timeout: 60000,
    }),
  documentUrl: (onboardingId: string, docId: string) =>
    `/api/v1/onboarding/${encodeURIComponent(onboardingId)}/documents/${encodeURIComponent(docId)}`,
};

export default api;
