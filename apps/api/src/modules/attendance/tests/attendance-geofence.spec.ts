import { BadRequestException, HttpException, HttpStatus } from '@nestjs/common';
import {
  DEFAULT_ATTENDANCE_SETTINGS,
  DEFAULT_GEOFENCE_RADIUS_METERS,
  DEFAULT_OFFICE_LOCATION,
  MAX_MONTHLY_LATE_CHECKIN_REQUESTS,
} from '@hrms/shared';
import {
  evaluateOfficeGeofence,
  formatGeofenceDistance,
} from '@hrms/shared-utils';
import { AttendanceEngineService } from '../application/services/attendance-engine.service';
import { AttendancePunchService } from '../application/services/attendance-punch.service';

describe('Office 50m geofence enforcement', () => {
  const officeLat = DEFAULT_OFFICE_LOCATION.lat; // 12.9264217
  const officeLng = DEFAULT_OFFICE_LOCATION.lng; // 77.5510417

  it('defaults attendance settings to Gopalan Workspace - Banashankari with 50m radius', async () => {
    const prisma: any = {
      companySetting: {
        findUnique: jest.fn().mockResolvedValue({
          value: { office_locations: [] },
        }),
      },
      breakSession: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const notifications: any = {
      notifyEmployee: jest.fn(),
      notifyHr: jest.fn(),
      cleanHrEmployeeMessage: jest.fn(),
    };
    const engine = new AttendanceEngineService(prisma, notifications);

    const cfg = await engine.getAttendanceSettings('comp-1');

    expect(cfg.geofence_radius_meters).toBe(DEFAULT_GEOFENCE_RADIUS_METERS);
    expect(cfg.office_locations).toEqual([
      {
        name: 'Gopalan Workspace - Banashankari',
        lat: 12.9264217,
        lng: 77.5510417,
      },
    ]);
  });

  it('evaluates points within 50m as inside and >50m as outside', () => {
    const inside = evaluateOfficeGeofence(
      officeLat + 0.00025, // ~28m north
      officeLng,
      [DEFAULT_OFFICE_LOCATION],
      50,
    );
    expect(inside.withinGeofence).toBe(true);
    expect(inside.distanceMeters).toBeLessThan(50);

    const outside = evaluateOfficeGeofence(
      officeLat + 0.001, // ~111m north
      officeLng,
      [DEFAULT_OFFICE_LOCATION],
      50,
    );
    expect(outside.withinGeofence).toBe(false);
    expect(outside.distanceMeters).toBeGreaterThan(50);
    expect(formatGeofenceDistance(outside.distanceMeters!)).toContain('m');
  });

  describe('AttendancePunchService.checkin', () => {
    let punchService: AttendancePunchService;
    let prisma: any;
    let engine: any;
    let notifications: any;
    let audit: any;
    let redis: any;

    const employeeUser: any = {
      id: 'emp-1',
      name: 'Sachin',
      email: 'sachin@example.com',
      role: 'employee',
      companyId: 'comp-1',
      companySlug: 'worexa',
    };

    beforeEach(() => {
      prisma = {
        wfhRequest: { findFirst: jest.fn().mockResolvedValue(null) },
        attendanceRecord: {
          findFirst: jest.fn().mockResolvedValue(null),
          create: jest.fn().mockResolvedValue({ id: 'att-new' }),
          update: jest.fn().mockResolvedValue({ id: 'att-upd' }),
        },
        holiday: { findFirst: jest.fn().mockResolvedValue(null) },
        employee: { update: jest.fn().mockResolvedValue({}) },
        notification: { findFirst: jest.fn().mockResolvedValue(null) },
      };
      engine = {
        getAttendanceSettings: jest.fn().mockResolvedValue({
          checkin_open: '00:00',
          checkin_close: '23:59',
          late_after: '23:59',
          lunch_start: '13:30',
          lunch_end: '14:30',
          evening_start: '16:30',
          evening_end: '17:00',
          geofence_radius_meters: 50,
          office_locations: [{ ...DEFAULT_OFFICE_LOCATION }],
        }),
      };
      notifications = {
        notifyHr: jest.fn().mockResolvedValue(undefined),
        notifyEmployee: jest.fn().mockResolvedValue(undefined),
        cleanHrEmployeeMessage: jest.fn().mockResolvedValue(['msg', 'msg']),
      };
      audit = { log: jest.fn().mockResolvedValue(undefined) };
      redis = { invalidateCompanyDashboard: jest.fn().mockResolvedValue(undefined) };

      punchService = new AttendancePunchService(prisma, engine, notifications, audit, redis);
    });

    it('allows office clock-in without GPS coordinates since geofencing is disabled', async () => {
      const res = await punchService.checkin(employeeUser, {}, 'jest');

      expect(res.id).toBe('att-new');
      expect(prisma.attendanceRecord.create).toHaveBeenCalled();
    });

    it('allows office clock-in regardless of provided coordinates', async () => {
      const res = await punchService.checkin(
        employeeUser,
        { lat: officeLat + 0.002, lng: officeLng },
        'jest',
      );

      expect(res.id).toBe('att-new');
      expect(prisma.attendanceRecord.create).toHaveBeenCalled();
    });

    it('allows approved WFH employee to clock in from outside office geofence', async () => {
      prisma.wfhRequest.findFirst.mockResolvedValue({ id: 'wfh-1', status: 'approved' });

      const res = await punchService.checkin(
        employeeUser,
        { work_mode: 'wfh', lat: 13.0827, lng: 80.2707 },
        'jest',
      );

      expect(res.id).toBe('att-new');
      expect(res.mode).toBe('wfh');
    });

    it('allows office check-in up to 09:40 AM IST without sending an HR approval request', async () => {
      expect(DEFAULT_ATTENDANCE_SETTINGS.checkin_close).toBe('09:40');
      expect(DEFAULT_ATTENDANCE_SETTINGS.late_after).toBe('09:40');

      engine.getAttendanceSettings.mockResolvedValue({
        checkin_open: '09:00',
        late_after: '09:40',
        checkin_close: '09:40',
        lunch_start: '13:30',
        lunch_end: '14:30',
        evening_start: '16:30',
        evening_end: '17:00',
        geofence_radius_meters: 50,
        office_locations: [{ ...DEFAULT_OFFICE_LOCATION }],
      });

      jest.useFakeTimers();
      // 09:38:00 AM IST = 04:08:00 UTC
      jest.setSystemTime(new Date('2026-12-14T04:08:00.000Z'));

      try {
        const res = await punchService.checkin(
          employeeUser,
          { lat: officeLat, lng: officeLng, accuracy: 10 },
          'jest',
        );
        expect(res.id).toBe('att-new');
        expect(res.status).toBe('present');
        expect(res.late_minutes).toBe(0);
        expect(notifications.notifyHr).toHaveBeenCalledWith(
          'comp-1',
          'Employee Check-In',
          expect.stringContaining('checked in'),
          'info',
        );
        expect(notifications.notifyHr).not.toHaveBeenCalledWith(
          'comp-1',
          'Late Check-In Approval',
          expect.anything(),
          expect.anything(),
          expect.anything(),
        );
      } finally {
        jest.useRealTimers();
      }
    });

    it('allows employees to check in on a company holiday', async () => {
      prisma.holiday.findFirst.mockResolvedValue({
        id: 'hol-1',
        title: "New Year's Day",
        date: new Date('2027-01-01T00:00:00.000Z'),
      });
      engine.getAttendanceSettings.mockResolvedValue({
        checkin_open: '09:00',
        late_after: '09:40',
        checkin_close: '09:40',
        lunch_start: '13:30',
        lunch_end: '14:30',
        evening_start: '16:30',
        evening_end: '17:00',
        geofence_radius_meters: 50,
        office_locations: [{ ...DEFAULT_OFFICE_LOCATION }],
      });

      jest.useFakeTimers();
      jest.setSystemTime(new Date('2027-01-01T03:45:00.000Z')); // 09:15 AM IST

      try {
        const res = await punchService.checkin(
          employeeUser,
          { lat: officeLat, lng: officeLng, accuracy: 10 },
          'jest',
        );
        expect(res.id).toBe('att-new');
        expect(res.status).toBe('present');
      } finally {
        jest.useRealTimers();
      }
    });

    it('sends Late Check-In Approval request to HR with 202 Accepted when employee clocks in after 09:40 AM cutoff', async () => {
      expect(DEFAULT_ATTENDANCE_SETTINGS.checkin_close).toBe('09:40');
      expect(DEFAULT_ATTENDANCE_SETTINGS.late_after).toBe('09:40');

      engine.getAttendanceSettings.mockResolvedValue({
        checkin_open: '09:00',
        late_after: '09:40',
        checkin_close: '09:40',
        lunch_start: '13:30',
        lunch_end: '14:30',
        evening_start: '16:30',
        evening_end: '17:00',
        geofence_radius_meters: 50,
        office_locations: [{ ...DEFAULT_OFFICE_LOCATION }],
      });

      jest.useFakeTimers();
      // 09:41:00 AM IST = 04:11:00 UTC
      jest.setSystemTime(new Date('2026-12-14T04:11:00.000Z'));

      try {
        await punchService.checkin(
          employeeUser,
          { lat: officeLat, lng: officeLng, accuracy: 10 },
          'jest',
        );
        fail('Expected 202 HttpException');
      } catch (err: any) {
        expect(err).toBeInstanceOf(HttpException);
        expect(err.getStatus()).toBe(HttpStatus.ACCEPTED);
        expect(err.message).toContain('09:40 IST');
        expect(notifications.notifyHr).toHaveBeenCalledWith(
          'comp-1',
          'Late Check-In Approval',
          expect.any(String),
          'warning',
          expect.objectContaining({
            eventType: 'attendance_approval.created',
            sourceEmployeeId: 'emp-1',
            check_in_date: '2026-12-14',
          }),
        );
        expect(redis.invalidateCompanyDashboard).toHaveBeenCalledWith('comp-1');
        expect(prisma.attendanceRecord.create).not.toHaveBeenCalled();
      } finally {
        jest.useRealTimers();
      }
    });

    it('allows a 4th+ late check-in approval request in the same month with 202 Accepted and notifies HR', async () => {
      expect(MAX_MONTHLY_LATE_CHECKIN_REQUESTS).toBeNull();

      engine.getAttendanceSettings.mockResolvedValue({
        checkin_open: '09:00',
        late_after: '09:40',
        checkin_close: '09:40',
        lunch_start: '13:30',
        lunch_end: '14:30',
        evening_start: '16:30',
        evening_end: '17:00',
        geofence_radius_meters: 50,
        office_locations: [{ ...DEFAULT_OFFICE_LOCATION }],
      });

      prisma.notification.findFirst = jest.fn().mockResolvedValue(null);
      prisma.notification.findMany = jest.fn().mockResolvedValue([
        { id: 'n-1', metadata: { check_in_date: '2026-12-02' } },
        { id: 'n-2', metadata: { check_in_date: '2026-12-05' } },
        { id: 'n-3', metadata: { check_in_date: '2026-12-10' } },
      ]);

      jest.useFakeTimers();
      jest.setSystemTime(new Date('2026-12-14T04:15:00.000Z')); // 09:45 AM IST

      try {
        await punchService.checkin(
          employeeUser,
          { lat: officeLat, lng: officeLng, accuracy: 10 },
          'jest',
        );
        fail('Expected 202 HttpException');
      } catch (err: any) {
        expect(err).toBeInstanceOf(HttpException);
        expect(err.getStatus()).toBe(HttpStatus.ACCEPTED);
        expect(err.message).toContain('Request #4 this month');
        expect(notifications.notifyHr).toHaveBeenCalledWith(
          'comp-1',
          'Late Check-In Approval',
          expect.any(String),
          'warning',
          expect.objectContaining({
            request_number: 4,
            monthly_limit: null,
            sourceRequestId: 'emp-1:2026-12-14:4',
          }),
        );
        expect(redis.invalidateCompanyDashboard).toHaveBeenCalledWith('comp-1');
      } finally {
        jest.useRealTimers();
      }
    });

    it('returns pending 202 response on same-day retry without consuming extra monthly quota', async () => {
      engine.getAttendanceSettings.mockResolvedValue({
        checkin_open: '09:00',
        late_after: '09:40',
        checkin_close: '09:40',
        lunch_start: '13:30',
        lunch_end: '14:30',
        evening_start: '16:30',
        evening_end: '17:00',
        geofence_radius_meters: 50,
        office_locations: [{ ...DEFAULT_OFFICE_LOCATION }],
      });

      prisma.notification.findFirst = jest.fn().mockResolvedValue({ id: 'n-today' });

      jest.useFakeTimers();
      jest.setSystemTime(new Date('2026-12-14T04:15:00.000Z'));

      try {
        await punchService.checkin(
          employeeUser,
          { lat: officeLat, lng: officeLng, accuracy: 10 },
          'jest',
        );
        fail('Expected 202 HttpException');
      } catch (err: any) {
        expect(err).toBeInstanceOf(HttpException);
        expect(err.getStatus()).toBe(HttpStatus.ACCEPTED);
        expect(notifications.notifyHr).not.toHaveBeenCalled();
      } finally {
        jest.useRealTimers();
      }
    });

    it('lets employee re-request without monthly cap when a prior request was rejected', async () => {
      engine.getAttendanceSettings.mockResolvedValue({
        checkin_open: '09:00',
        late_after: '09:40',
        checkin_close: '09:40',
        lunch_start: '13:30',
        lunch_end: '14:30',
        evening_start: '16:30',
        evening_end: '17:00',
        geofence_radius_meters: 50,
        office_locations: [{ ...DEFAULT_OFFICE_LOCATION }],
      });

      // No pending request today (`NOT: ;decision=`), 1 rejected request earlier today
      prisma.notification.findFirst = jest.fn().mockResolvedValue(null);
      prisma.notification.findMany = jest.fn().mockResolvedValue([
        {
          id: 'n-1',
          sourceRequestId: 'emp-1:2026-12-14:1',
          message: 'Sachin has requested late check-in approval;decision=rejected',
          metadata: { check_in_date: '2026-12-14' },
        },
      ]);

      jest.useFakeTimers();
      jest.setSystemTime(new Date('2026-12-14T04:15:00.000Z'));

      try {
        await punchService.checkin(
          employeeUser,
          { lat: officeLat, lng: officeLng, accuracy: 10 },
          'jest',
        );
        fail('Expected 202 HttpException');
      } catch (err: any) {
        expect(err).toBeInstanceOf(HttpException);
        expect(err.getStatus()).toBe(HttpStatus.ACCEPTED);
        expect(err.message).toContain('Request #2 this month');
        expect(notifications.notifyHr).toHaveBeenCalledWith(
          'comp-1',
          'Late Check-In Approval',
          expect.any(String),
          'warning',
          expect.objectContaining({
            request_number: 2,
            monthly_limit: null,
            sourceRequestId: 'emp-1:2026-12-14:2',
          }),
        );
      } finally {
        jest.useRealTimers();
      }
    });
  });

  describe('HR attendance settings persistence & validation', () => {
    it('normalizes HH:MM:SS timings, validates schedules & office locations, and saves companySetting', async () => {
      const prisma: any = {
        companySetting: { upsert: jest.fn().mockResolvedValue({}) },
      };
      const engine: any = {
        getAttendanceSettings: jest.fn().mockResolvedValue({
          checkin_open: '09:00',
          late_after: '09:45',
          checkin_close: '10:45',
          checkout_open: '18:30',
          checkout_close: '19:00',
          lunch_start: '13:30',
          lunch_end: '14:30',
          lunch_duration_min: 60,
          evening_start: '16:30',
          evening_end: '17:00',
          evening_duration_min: 30,
          absence_mark_after: '13:00',
          geofence_radius_meters: 50,
          office_locations: [{ ...DEFAULT_OFFICE_LOCATION }],
          devices: [],
        }),
      };
      const notifications: any = {
        notifyHr: jest.fn(),
        notifyEmployee: jest.fn(),
        cleanHrEmployeeMessage: jest.fn(),
      };
      const audit: any = { log: jest.fn().mockResolvedValue(undefined) };
      const redis: any = {
        invalidateCompanyDashboard: jest.fn().mockResolvedValue(undefined),
        setJson: jest.fn().mockResolvedValue(undefined),
        delByPrefix: jest.fn().mockResolvedValue(undefined),
      };
      const service = new AttendancePunchService(prisma, engine, notifications, audit, redis);

      const hrUser: any = {
        id: 'hr-1',
        name: 'HR Admin',
        email: 'hr@example.com',
        role: 'hr',
        companyId: 'comp-1',
        companySlug: 'worexa',
      };
      const saved = await service.updateSettings(
        hrUser,
        {
          checkin_open: '09:15:00',
          late_after: '09:45',
          checkin_close: '11:00',
          geofence_radius_meters: 120,
          office_locations: [{ name: 'HQ Bengaluru', lat: '12.9716', lng: '77.5946' }],
        },
      );

      expect(saved.checkin_open).toBe('09:15');
      expect(saved.geofence_radius_meters).toBe(120);
      expect(saved.office_locations).toEqual([{ name: 'HQ Bengaluru', lat: 12.9716, lng: 77.5946 }]);
      expect(typeof saved.updated_at).toBe('string');
      expect(prisma.companySetting.upsert).toHaveBeenCalledTimes(1);
      expect(audit.log).toHaveBeenCalled();
      expect(redis.invalidateCompanyDashboard).toHaveBeenCalledWith('comp-1');
      expect(redis.setJson).toHaveBeenCalledWith(
        'att:settings:ver:comp-1',
        { v: saved.updated_at },
        86400,
      );
      expect(redis.delByPrefix).toHaveBeenCalledWith('notif:sum:comp-1:');
    });

    it('rejects inverted lunch schedule and invalid office location entries', async () => {
      const prisma: any = { companySetting: { upsert: jest.fn() } };
      const engine: any = {
        getAttendanceSettings: jest.fn().mockResolvedValue({
          checkin_open: '09:00',
          late_after: '09:45',
          checkin_close: '10:45',
          checkout_open: '18:30',
          checkout_close: '19:00',
          lunch_start: '13:30',
          lunch_end: '14:30',
          evening_start: '16:30',
          evening_end: '17:00',
        }),
      };
      const service = new AttendancePunchService(
        prisma,
        engine,
        { notifyHr: jest.fn(), notifyEmployee: jest.fn(), cleanHrEmployeeMessage: jest.fn() } as any,
        { log: jest.fn() } as any,
      );
      const hrUser: any = { id: 'hr-1', role: 'hr', companyId: 'comp-1' };

      await expect(
        service.updateSettings(hrUser, { lunch_start: '15:00', lunch_end: '14:00' }),
      ).rejects.toThrow(BadRequestException);

      await expect(
        service.updateSettings(hrUser, { office_locations: [{ name: 'Incomplete', lat: '', lng: '' }] }),
      ).rejects.toThrow(BadRequestException);

      expect(prisma.companySetting.upsert).not.toHaveBeenCalled();
    });
  });

  describe('AttendancePunchService.checkout 8-hour daily requirement', () => {
    it('blocks check-out with CHECKOUT_QUOTA_NOT_MET when productive worked seconds are under 8 hours (28800s)', async () => {
      jest.useFakeTimers();
      // 18:35 IST = 13:05 UTC on 2026-12-14
      jest.setSystemTime(new Date('2026-12-14T13:05:00.000Z'));

      const prisma: any = {
        attendanceRecord: {
          findFirst: jest.fn().mockResolvedValue({
            id: 'att-1',
            companyId: 'comp-1',
            employeeId: 'emp-1',
            date: new Date('2026-12-14T00:00:00.000Z'),
            checkIn: '10:30:00',
            checkOut: null,
            isCheckedOut: false,
            activeActivityType: 'working',
            status: 'present',
            requiredWorkSeconds: 28800,
          }),
          update: jest.fn().mockResolvedValue({ id: 'att-1' }),
        },
        breakSession: { findFirst: jest.fn().mockResolvedValue(null) },
      };
      const engine: any = {
        getAttendanceSettings: jest.fn().mockResolvedValue({
          checkout_open: '18:30',
          checkout_close: '19:00',
        }),
        syncAutoBreaksForEmployee: jest.fn().mockImplementation(async (_c, _s, _e, r) => r),
        transitionActivityFields: jest.fn().mockReturnValue({ activeActivityType: 'CHECKED_OUT' }),
        calcLiveDurations: jest.fn().mockReturnValue({
          live_productive_working_seconds: 25200, // 7 hours (< 8h required)
          worked_seconds: 25200,
          working_hours: '07:00:00',
          net_working_hours: '07:00:00',
          total_break_seconds: 0,
          overtime_seconds: 0,
          overtime_hours: '00:00:00',
        }),
      };
      const notifications: any = {
        notifyHr: jest.fn().mockResolvedValue(undefined),
        notifyEmployee: jest.fn().mockResolvedValue(undefined),
      };
      const redis: any = {
        invalidateCompanyDashboard: jest.fn().mockResolvedValue(undefined),
      };
      const service = new AttendancePunchService(
        prisma,
        engine,
        notifications,
        { log: jest.fn() } as any,
        redis,
      );
      const empUser: any = {
        id: 'emp-1',
        name: 'Sachin',
        role: 'employee',
        companyId: 'comp-1',
        companySlug: 'worexa',
      };

      try {
        await service.checkout(empUser);
        fail('Expected BadRequestException when 8-hour quota is not yet met');
      } catch (err: any) {
        expect(err).toBeInstanceOf(BadRequestException);
        const body = err.getResponse();
        expect(body.code).toBe('CHECKOUT_QUOTA_NOT_MET');
        expect(body.remaining_seconds).toBe(3600);
        expect(prisma.attendanceRecord.update).not.toHaveBeenCalled();
      } finally {
        jest.useRealTimers();
      }
    });

    it('allows check-out and records present once the employee meets 8 hours (28800s)', async () => {
      jest.useFakeTimers();
      jest.setSystemTime(new Date('2026-12-14T13:05:00.000Z')); // 18:35 IST

      const prisma: any = {
        attendanceRecord: {
          findFirst: jest.fn().mockResolvedValue({
            id: 'att-1',
            companyId: 'comp-1',
            employeeId: 'emp-1',
            date: new Date('2026-12-14T00:00:00.000Z'),
            checkIn: '09:00:00',
            checkOut: null,
            isCheckedOut: false,
            activeActivityType: 'working',
            status: 'present',
            requiredWorkSeconds: 28800,
          }),
          update: jest.fn().mockResolvedValue({ id: 'att-1' }),
        },
        breakSession: { findFirst: jest.fn().mockResolvedValue(null) },
      };
      const engine: any = {
        getAttendanceSettings: jest.fn().mockResolvedValue({
          checkout_open: '18:30',
          checkout_close: '19:00',
        }),
        syncAutoBreaksForEmployee: jest.fn().mockImplementation(async (_c, _s, _e, r) => r),
        transitionActivityFields: jest.fn().mockReturnValue({ activeActivityType: 'CHECKED_OUT' }),
        calcLiveDurations: jest.fn().mockReturnValue({
          live_productive_working_seconds: 28800, // full 8 hours
          worked_seconds: 28800,
          working_hours: '08:00:00',
          net_working_hours: '08:00:00',
          total_break_seconds: 5400,
          overtime_seconds: 0,
          overtime_hours: '00:00:00',
        }),
      };
      const notifications: any = {
        notifyHr: jest.fn().mockResolvedValue(undefined),
        notifyEmployee: jest.fn().mockResolvedValue(undefined),
      };
      const service = new AttendancePunchService(
        prisma,
        engine,
        notifications,
        { log: jest.fn() } as any,
        { invalidateCompanyDashboard: jest.fn().mockResolvedValue(undefined) } as any,
      );
      const empUser: any = {
        id: 'emp-1',
        name: 'Sachin',
        role: 'employee',
        companyId: 'comp-1',
        companySlug: 'worexa',
      };

      try {
        const res = await service.checkout(empUser);

        expect(res.status).toBe('present');
        expect(notifications.notifyHr).not.toHaveBeenCalled();
      } finally {
        jest.useRealTimers();
      }
    });
  });
});
