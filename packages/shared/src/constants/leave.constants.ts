export const CANONICAL_LEAVE_TYPES = [
  'casual',
  'sick',
  'earned',
  'unpaid',
  'other',
] as const;

export type CanonicalLeaveType = (typeof CANONICAL_LEAVE_TYPES)[number];

export const ALLOWED_LEAVE_TYPE_INPUTS = [
  'casual',
  'sick',
  'earned',
  'unpaid',
  'lop',
  'loss_of_pay',
  'other',
] as const;

export const LEAVE_TYPE_LABELS: Record<CanonicalLeaveType, string> = {
  casual: 'Casual Leave',
  sick: 'Sick Leave',
  earned: 'Earned Leave',
  unpaid: 'Unpaid / LOP',
  other: 'Other Leave',
};

export const QUOTA_LEAVE_TYPES = ['casual', 'sick', 'earned', 'other'] as const;
export type QuotaLeaveType = (typeof QUOTA_LEAVE_TYPES)[number];

export const DEFAULT_LEAVE_POLICY_QUOTAS: Record<QuotaLeaveType, number> = {
  casual: 12,
  sick: 8,
  earned: 15,
  other: 5,
};

export const HALF_DAY_SESSIONS = ['first_half', 'second_half'] as const;
export type HalfDaySession = (typeof HALF_DAY_SESSIONS)[number];

export const HALF_DAY_SESSION_LABELS: Record<HalfDaySession, string> = {
  first_half: 'First Half (Morning)',
  second_half: 'Second Half (Afternoon)',
};

export function normalizeLeaveType(raw: string | null | undefined): CanonicalLeaveType | null {
  const key = String(raw || '').trim().toLowerCase().replace(/\s+/g, '_');
  if (key === 'unpaid' || key === 'lop' || key === 'loss_of_pay') return 'unpaid';
  if (key === 'casual' || key === 'sick' || key === 'earned' || key === 'other') return key;
  return null;
}
