import { calculateOvertime } from '../algorithms/overtime.calculator';
import {
  calculateMergedBreakSeconds,
  hasOverlappingTimeIntervals,
  toNormalizedTimeInterval,
} from '../algorithms/shift-overlap.validator';

describe('overtime.calculator & shift-overlap.validator', () => {
  it('computes exact zero overtime under threshold and positive overtime above threshold', () => {
    expect(calculateOvertime(28000, 28800)).toEqual({
      required_work_seconds: 28800,
      overtime_seconds: 0,
      overtime_hours: '00:00:00',
    });

    expect(calculateOvertime(34200, 28800)).toEqual({
      required_work_seconds: 28800,
      overtime_seconds: 5400,
      overtime_hours: '01:30:00',
    });
  });

  it('handles overnight shift interval wrap-around past midnight', () => {
    const overnight = toNormalizedTimeInterval('22:00:00', '02:00:00');
    expect(overnight).not.toBeNull();
    expect(overnight!.endSecond - overnight!.startSecond).toBe(4 * 3600);
  });

  it('detects overlapping intervals and merges overlapping break windows cleanly', () => {
    const intervals = [
      toNormalizedTimeInterval('13:00', '14:00')!,
      toNormalizedTimeInterval('13:30', '14:30')!,
    ];
    expect(hasOverlappingTimeIntervals(intervals)).toBe(true);

    // 13:00-14:00 + 13:30-14:30 merges to 1h30m (5400s), plus 16:30-17:00 (1800s) = 7200s
    const total = calculateMergedBreakSeconds([
      { started_at: '13:00', ended_at: '14:00' },
      { started_at: '13:30', ended_at: '14:30' },
      { started_at: '16:30', ended_at: '17:00' },
    ]);
    expect(total).toBe(7200);
  });
});
