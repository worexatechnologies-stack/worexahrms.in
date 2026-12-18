import { DEFAULT_REQUIRED_WORK_SECONDS } from '@hrms/shared';
import { formatHmsFromSeconds } from '@hrms/shared-utils';
import { calculateOvertime } from './overtime.calculator';
import { calculateMergedBreakSeconds } from './shift-overlap.validator';

export interface AttendanceDurationInput {
  dateStr: string;
  checkIn?: string | null;
  checkOut?: string | null;
  isCheckedOut?: boolean;
  isPaused?: boolean;
  pauseReason?: string | null;
  pausedAtMs?: number | null;
  lastResumedAtMs?: number | null;
  clockInAtMs?: number | null;
  checkInIstMs?: number | null;
  checkOutIstMs?: number | null;
  activeActivityType?: string | null;
  workMode?: string | null;
  accumulatedWorkSeconds?: number;
  accumulatedMeetingSeconds?: number;
  accumulatedLunchSeconds?: number;
  accumulatedBreakSeconds?: number;
  accumulatedExtendedBreakSeconds?: number;
  wfhWorkingSeconds?: number;
  officeWorkingSeconds?: number;
  presencePauseSeconds?: number;
  requiredWorkSeconds?: number;
  source?: string | null;
  breaks?: Array<{ break_type?: string; started_at?: string; ended_at?: string }>;
  companySlug: string;
  nowMs?: number;
}

export interface LiveDurationsOutput {
  live_work_seconds: number;
  live_meeting_seconds: number;
  live_lunch_seconds: number;
  live_break_seconds: number;
  live_extended_break_seconds: number;
  live_wfh_working_seconds: number;
  live_office_working_seconds: number;
  live_productive_working_seconds: number;
  live_total_session_seconds: number;
  worked_seconds: number;
  total_break_seconds: number;
  net_working_hours: string;
  working_hours: string;
  overtime_seconds: number;
  overtime_hours: string;
}

export function resolveLiveStartMs(input: AttendanceDurationInput, nowMs: number): number {
  const sessionMs = input.lastResumedAtMs || input.clockInAtMs || 0;
  const checkInMs = input.checkInIstMs || 0;
  const accumulated =
    (input.accumulatedWorkSeconds || 0) +
    (input.accumulatedMeetingSeconds || 0) +
    (input.accumulatedLunchSeconds || 0) +
    (input.accumulatedBreakSeconds || 0) +
    (input.accumulatedExtendedBreakSeconds || 0);

  if (accumulated === 0 && checkInMs && (!sessionMs || sessionMs > checkInMs)) {
    return checkInMs;
  }
  return sessionMs || nowMs;
}

/**
 * Pure deterministic attendance duration calculation (manual snapshot + live state machine buckets).
 */
export function computeLiveWorkingDurations(input: AttendanceDurationInput): LiveDurationsOutput {
  let isPaused = Boolean(input.isPaused);
  let pauseReason = input.pauseReason ?? null;
  if (isPaused && pauseReason === 'Auto-Paused: System Sleep / Inactivity') {
    isPaused = false;
    pauseReason = null;
  }

  const nowMs = input.nowMs ?? Date.now();
  const breaksRaw = Array.isArray(input.breaks) ? input.breaks : [];
  const requiredSecs = input.requiredWorkSeconds || DEFAULT_REQUIRED_WORK_SECONDS;

  if (breaksRaw.length > 0 && input.checkIn && input.checkInIstMs) {
    const manualBreakSecs = calculateMergedBreakSeconds(breaksRaw);
    const lunchBreakSecs = calculateMergedBreakSeconds(
      breaksRaw.filter((b) => String(b?.break_type || '').toLowerCase() === 'lunch'),
    );
    const endMs = input.checkOut && input.checkOutIstMs ? input.checkOutIstMs : nowMs;

    let presencePauseSecs = input.presencePauseSeconds || 0;
    if (
      isPaused &&
      pauseReason === 'Presence Paused: HRMS tab closed or screen locked' &&
      input.pausedAtMs
    ) {
      presencePauseSecs += Math.max(0, Math.floor((nowMs - input.pausedAtMs) / 1000));
    }

    const productiveSecs = Math.max(
      0,
      Math.floor((endMs - input.checkInIstMs) / 1000) - lunchBreakSecs - presencePauseSecs,
    );
    const ot = calculateOvertime(productiveSecs, requiredSecs);
    const formatted = formatHmsFromSeconds(productiveSecs);

    return {
      live_work_seconds: productiveSecs,
      live_meeting_seconds: 0,
      live_lunch_seconds: lunchBreakSecs,
      live_break_seconds: Math.max(0, manualBreakSecs - lunchBreakSecs),
      live_extended_break_seconds: 0,
      live_wfh_working_seconds: input.workMode === 'wfh' ? productiveSecs : 0,
      live_office_working_seconds: input.workMode === 'wfh' ? 0 : productiveSecs,
      live_productive_working_seconds: productiveSecs,
      live_total_session_seconds: productiveSecs + lunchBreakSecs,
      worked_seconds: productiveSecs,
      total_break_seconds: manualBreakSecs,
      net_working_hours: formatted,
      working_hours: formatted,
      overtime_seconds: ot.overtime_seconds,
      overtime_hours: ot.overtime_hours,
    };
  }

  const lastResumedMs = resolveLiveStartMs(input, nowMs);
  const delta = Math.max(0, Math.floor((nowMs - lastResumedMs) / 1000));

  let workSecs = input.accumulatedWorkSeconds || 0;
  let meetingSecs = input.accumulatedMeetingSeconds || 0;
  let lunchSecs = input.accumulatedLunchSeconds || 0;
  let breakSecs = input.accumulatedBreakSeconds || 0;
  const extendedSecs = input.accumulatedExtendedBreakSeconds || 0;
  let wfhSecs = input.wfhWorkingSeconds || 0;
  let officeSecs = input.officeWorkingSeconds || 0;

  let activeType = input.activeActivityType || 'working';
  if (input.companySlug === 'viyana') activeType = 'working';
  const isCheckedOut = Boolean(input.isCheckedOut || input.checkOut);

  if (!isCheckedOut) {
    if (isPaused) {
      breakSecs += delta;
    } else if (activeType === 'working') {
      workSecs += delta;
      if ((input.workMode || 'office') === 'wfh') wfhSecs += delta;
      else officeSecs += delta;
    } else if (activeType === 'meeting') {
      meetingSecs += delta;
      if ((input.workMode || 'office') === 'wfh') wfhSecs += delta;
      else officeSecs += delta;
    } else if (activeType === 'lunch') {
      lunchSecs += delta;
    } else if (activeType === 'break') {
      breakSecs += delta;
    }

    if (!isPaused && input.checkInIstMs && input.source !== 'hr_productive_override') {
      const tracked = workSecs + meetingSecs + lunchSecs + breakSecs;
      const missingWork = Math.max(0, Math.floor((nowMs - input.checkInIstMs) / 1000) - tracked);
      if (missingWork > 60) {
        workSecs += missingWork;
        if ((input.workMode || 'office') === 'wfh') wfhSecs += missingWork;
        else officeSecs += missingWork;
      }
    }
  }

  const productiveSecs = workSecs + meetingSecs + breakSecs;
  const totalSession = productiveSecs + lunchSecs;
  if ((input.workMode || 'office') === 'wfh') wfhSecs += breakSecs;
  else officeSecs += breakSecs;
  const ot = calculateOvertime(productiveSecs, requiredSecs);
  const formatted = formatHmsFromSeconds(productiveSecs);

  return {
    live_work_seconds: workSecs,
    live_meeting_seconds: meetingSecs,
    live_lunch_seconds: lunchSecs,
    live_break_seconds: breakSecs,
    live_extended_break_seconds: extendedSecs,
    live_wfh_working_seconds: wfhSecs,
    live_office_working_seconds: officeSecs,
    live_productive_working_seconds: productiveSecs,
    live_total_session_seconds: totalSession,
    worked_seconds: productiveSecs,
    total_break_seconds: lunchSecs + breakSecs,
    net_working_hours: formatted,
    working_hours: formatted,
    overtime_seconds: ot.overtime_seconds,
    overtime_hours: ot.overtime_hours,
  };
}

export interface ScheduledBreakWindowMs {
  startMs: number;
  endMs: number;
}

export interface IndividualCheckoutEstimate {
  eligible: boolean;
  remaining_work_seconds: number;
  estimated_unlock_ms: number;
}

/**
 * Estimates when an individual employee will complete their required daily working quota
 * (e.g. 28,800s = 8h) given their current productive seconds and upcoming scheduled break windows.
 */
export function estimateIndividualCheckoutUnlockMs(params: {
  nowMs: number;
  productiveSeconds: number;
  requiredWorkSeconds?: number;
  scheduledBreakWindows?: ScheduledBreakWindowMs[];
}): IndividualCheckoutEstimate {
  const safeRequired =
    params.requiredWorkSeconds && params.requiredWorkSeconds > 0
      ? Math.floor(params.requiredWorkSeconds)
      : DEFAULT_REQUIRED_WORK_SECONDS;
  const safeProductive = Math.max(0, Math.floor(params.productiveSeconds || 0));
  const remainingWorkSecs = Math.max(0, safeRequired - safeProductive);

  if (remainingWorkSecs === 0) {
    return {
      eligible: true,
      remaining_work_seconds: 0,
      estimated_unlock_ms: params.nowMs,
    };
  }

  const windows = [...(params.scheduledBreakWindows || [])]
    .filter((w) => Number.isFinite(w.startMs) && Number.isFinite(w.endMs) && w.endMs > w.startMs)
    .sort((a, b) => a.startMs - b.startMs);

  let cursorMs = params.nowMs;
  let remainingMs = remainingWorkSecs * 1000;

  for (const w of windows) {
    if (w.endMs <= cursorMs) continue;
    if (cursorMs < w.startMs) {
      const workBeforeBreakMs = w.startMs - cursorMs;
      if (remainingMs <= workBeforeBreakMs) {
        return {
          eligible: false,
          remaining_work_seconds: remainingWorkSecs,
          estimated_unlock_ms: cursorMs + remainingMs,
        };
      }
      remainingMs -= workBeforeBreakMs;
    }
    cursorMs = w.endMs;
  }

  return {
    eligible: false,
    remaining_work_seconds: remainingWorkSecs,
    estimated_unlock_ms: cursorMs + remainingMs,
  };
}
