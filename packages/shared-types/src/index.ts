export type UserRole = 'hr' | 'ceo' | 'employee';

export type TenantSlug = 'worexa' | 'viyana' | string;

export type AttendanceStatus =
  | 'present'
  | 'absent'
  | 'late'
  | 'early_checkout'
  | 'half_day'
  | 'requires_review';

export type ActivityState = 'working' | 'meeting' | 'break' | 'lunch' | 'pause' | 'CHECKED_OUT';

export type LeaveStatus = 'pending' | 'approved' | 'rejected';

export type PayrollStatus = 'draft' | 'published';

export type WorkMode = 'office' | 'wfh';

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  company_id?: string;
  company_name: string;
  company_slug: string;
  profile_image?: string | null;
  branch?: string | null;
  department?: string | null;
  sound_enabled?: boolean;
  voice_enabled?: boolean;
  voice_volume?: number;
  selected_voice?: string;
}

export interface DateRangeInterval {
  startDate: string; // YYYY-MM-DD
  endDate: string;   // YYYY-MM-DD
}

export interface TimeIntervalSeconds {
  startSecond: number;
  endSecond: number;
  label?: string;
}

export interface OrgNode {
  employeeId: string;
  name: string;
  designation?: string | null;
  managerId?: string | null;
  children: OrgNode[];
}
