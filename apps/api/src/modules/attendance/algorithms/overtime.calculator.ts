import { formatHmsFromSeconds } from '@hrms/shared-utils';

export interface OvertimeResult {
  required_work_seconds: number;
  overtime_seconds: number;
  overtime_hours: string;
}

/**
 * Pure deterministic overtime calculator based on productive seconds vs required shift duration.
 */
export function calculateOvertime(
  productiveSeconds: number,
  requiredWorkSeconds = 28800,
): OvertimeResult {
  const safeProductive = Math.max(0, Math.floor(productiveSeconds || 0));
  const safeRequired = Math.max(0, Math.floor(requiredWorkSeconds || 28800));
  const overtimeSeconds = Math.max(0, safeProductive - safeRequired);
  return {
    required_work_seconds: safeRequired,
    overtime_seconds: overtimeSeconds,
    overtime_hours: formatHmsFromSeconds(overtimeSeconds),
  };
}
