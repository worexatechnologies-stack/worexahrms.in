import 'reflect-metadata';
import { PATH_METADATA } from '@nestjs/common/constants';
import { AttendanceController } from '../presentation/controllers/attendance.controller';

describe('AttendanceController HTTP surface', () => {
  it('excludes dormant live-pause routes while keeping all active attendance routes registered', () => {
    const proto = AttendanceController.prototype as Record<string, any>;
    const registeredPaths = Object.getOwnPropertyNames(proto)
      .filter((key) => key !== 'constructor' && typeof proto[key] === 'function')
      .map((key) => Reflect.getMetadata(PATH_METADATA, proto[key]))
      .filter((p): p is string => typeof p === 'string');

    for (const removedRoute of [
      'hr-pause-timer',
      'hr-resume-timer',
      'hr-override-auto-pause',
      'employee-presence-pause',
      'employee-presence-resume',
    ]) {
      expect(registeredPaths).not.toContain(removedRoute);
    }

    for (const activeRoute of [
      'today',
      'settings',
      'checkin',
      'checkout',
      'start-break',
      'end-break',
      'request-break',
      'request-early-checkout',
      'approve-late-checkin',
      'reject-late-checkin',
      'reset-late-checkin-tokens',
      'set-productive-time',
    ]) {
      expect(registeredPaths).toContain(activeRoute);
    }
  });
});
