import type {
  AttendanceStatus,
  AuthUser,
  LeaveStatus,
  PayrollStatus,
  WorkMode,
} from '@hrms/shared-types';

export interface ApiEnvelope<T = unknown> {
  success: boolean;
  message: string;
  data: T;
  errors?: Record<string, string[]>;
}

export interface PaginationMeta {
  page: number;
  per_page: number;
  total: number;
  total_pages?: number;
}

export interface LoginResponseContract {
  user: AuthUser;
  access_token: string;
}

export interface PayrollRecordContract {
  id: string;
  employee_id: string;
  month: number;
  year: number;
  basic_salary: number;
  allowances: number;
  deductions: number;
  net_salary: number;
  status: PayrollStatus;
  published_at: string | null;
  created_at: string;
  employee_name?: string;
  employee_code?: string;
  department?: string;
  designation?: string;
}

export interface AttendanceRecordContract {
  id: string;
  employee_id: string;
  date: string;
  check_in: string | null;
  check_out: string | null;
  status: AttendanceStatus;
  mode: WorkMode;
  working_hours: string | null;
  live_productive_working_seconds: number;
  total_break_seconds: number;
  overtime_seconds: number;
}

export interface LeaveRecordContract {
  id: string;
  employee_id: string;
  leave_type: string;
  start_date: string;
  end_date: string;
  days: number;
  reason: string;
  status: LeaveStatus;
}
