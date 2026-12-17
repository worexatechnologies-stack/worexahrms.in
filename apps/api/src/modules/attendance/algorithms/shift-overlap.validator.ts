import type { TimeIntervalSeconds } from '@hrms/shared-types';
import { timeStringToSeconds } from '@hrms/shared-utils';

export interface RawBreakInterval {
  started_at?: string | null;
  ended_at?: string | null;
}

/**
 * Normalizes a HH:MM(:SS) interval to monotonic seconds, handling overnight wrap-around (+86400s).
 */
export function toNormalizedTimeInterval(
  startStr: string,
  endStr: string,
): TimeIntervalSeconds | null {
  if (!startStr || !endStr) return null;
  const startSecond = timeStringToSeconds(startStr);
  let endSecond = timeStringToSeconds(endStr);
  if (endSecond < startSecond) {
    endSecond += 86400;
  }
  return { startSecond, endSecond };
}

/**
 * O(n log n) sweep-line interval overlap check across break/shift windows.
 */
export function hasOverlappingTimeIntervals(intervals: readonly TimeIntervalSeconds[]): boolean {
  if (intervals.length <= 1) return false;
  const sorted = [...intervals].sort((a, b) => a.startSecond - b.startSecond);
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i].startSecond < sorted[i - 1].endSecond) {
      return true;
    }
  }
  return false;
}

/**
 * Computes total merged break duration without double-counting overlapping break windows (O(n log n)).
 */
export function calculateMergedBreakSeconds(breaks: readonly RawBreakInterval[]): number {
  const valid: TimeIntervalSeconds[] = [];
  for (const b of breaks) {
    if (!b?.started_at || !b?.ended_at) continue;
    const norm = toNormalizedTimeInterval(b.started_at, b.ended_at);
    if (norm && norm.endSecond > norm.startSecond) valid.push(norm);
  }
  if (valid.length === 0) return 0;

  valid.sort((a, b) => a.startSecond - b.startSecond);
  let mergedStart = valid[0].startSecond;
  let mergedEnd = valid[0].endSecond;
  let total = 0;

  for (let i = 1; i < valid.length; i++) {
    const cur = valid[i];
    if (cur.startSecond <= mergedEnd) {
      mergedEnd = Math.max(mergedEnd, cur.endSecond);
    } else {
      total += mergedEnd - mergedStart;
      mergedStart = cur.startSecond;
      mergedEnd = cur.endSecond;
    }
  }
  total += mergedEnd - mergedStart;
  return total;
}
