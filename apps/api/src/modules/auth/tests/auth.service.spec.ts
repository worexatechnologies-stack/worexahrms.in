import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import * as bcrypt from 'bcryptjs';
import { AuthService } from '../application/services/auth.service';
import { InMemoryCacheService } from '../../../infrastructure/cache/in-memory-cache.service';
import { RedisService } from '../../../infrastructure/cache/redis.service';

describe('AuthService', () => {
  let service: AuthService;
  let prisma: any;
  let jwtService: jest.Mocked<JwtService>;
  let configService: any;
  let notifications: any;
  let audit: any;
  let redisService: RedisService;

  beforeEach(() => {
    prisma = {
      company: { findMany: jest.fn(), findFirst: jest.fn() },
      user: { findFirst: jest.fn(), findUnique: jest.fn(), update: jest.fn() },
      employee: { findFirst: jest.fn(), findUnique: jest.fn(), update: jest.fn() },
      loginAttempt: {
        count: jest.fn().mockResolvedValue(0),
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn(),
        deleteMany: jest.fn(),
      },
      refreshToken: {
        create: jest.fn().mockResolvedValue({}),
        findUnique: jest.fn(),
        update: jest.fn().mockResolvedValue({}),
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
    };
    jwtService = {
      signAsync: jest.fn().mockResolvedValue('mock-jwt-access'),
      verifyAsync: jest.fn(),
    } as any;
    configService = {
      get: jest.fn((key: string) => {
        if (key === 'JWT_ACCESS_SECRET') return 'test-secret-key';
        if (key === 'NODE_ENV') return 'test';
        return undefined;
      }),
    };
    notifications = {
      notifyHr: jest.fn(),
      notifyEmployee: jest.fn(),
      createNotification: jest.fn(),
    };
    audit = { log: jest.fn() };
    redisService = new RedisService(configService, new InMemoryCacheService());

    service = new AuthService(prisma, jwtService, configService, notifications, audit, redisService);
  });

  it('verifies PHP $2y$ bcrypt hashes and triggers transparent rehash to $2b$', async () => {
    const plain = 'Worexa@2026';
    const bHash = await bcrypt.hash(plain, 10);
    const phpHash = `$2y$${bHash.slice(4)}`;
    const rehashSpy = jest.fn().mockResolvedValue(undefined);

    const valid = await service.verifyAndMaybeRehashPassword(plain, phpHash, rehashSpy);

    expect(valid).toBe(true);
    expect(rehashSpy).toHaveBeenCalledTimes(1);
    const upgraded = rehashSpy.mock.calls[0][0];
    expect(upgraded.startsWith('$2b$') || upgraded.startsWith('$2a$')).toBe(true);
  });

  it('rejects wrong passwords without invoking rehash', async () => {
    const hash = await bcrypt.hash('CorrectPass123', 10);
    const rehashSpy = jest.fn().mockResolvedValue(undefined);

    const valid = await service.verifyAndMaybeRehashPassword('WrongPass', hash, rehashSpy);

    expect(valid).toBe(false);
    expect(rehashSpy).not.toHaveBeenCalled();
  });

  it('rejects refresh token when hashed token does not match an active token', async () => {
    prisma.refreshToken.findUnique.mockResolvedValue(null);

    await expect(service.refresh('invalid-raw-token')).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('revokes all active user refresh tokens when a revoked token is replayed', async () => {
    prisma.refreshToken.findUnique.mockResolvedValue({
      id: 'rt-1',
      companyId: 'comp-1',
      subjectId: 'emp-1',
      revokedAt: new Date('2026-12-01T00:00:00Z'),
      expiresAt: new Date(Date.now() + 3600_000),
    });
    prisma.refreshToken.updateMany.mockResolvedValue({ count: 2 });

    await expect(service.refresh('replayed-token')).rejects.toThrow(UnauthorizedException);
    expect(prisma.refreshToken.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { companyId: 'comp-1', subjectId: 'emp-1', revokedAt: null },
      }),
    );
  });

  it('revokes all active refresh tokens when user changes password', async () => {
    const currentHash = await bcrypt.hash('OldPass@123', 10);
    prisma.employee.findUnique.mockResolvedValue({ id: 'emp-1', passwordHash: currentHash });
    prisma.employee.update.mockResolvedValue({ id: 'emp-1' });
    prisma.refreshToken.updateMany.mockResolvedValue({ count: 1 });

    await service.changePassword(
      {
        id: 'emp-1',
        name: 'Employee',
        email: 'emp@worexa.com',
        role: 'employee',
        companyId: 'comp-1',
        companyName: 'Worexa',
        companySlug: 'worexa',
        companyDb: 'worexa',
        soundEnabled: false,
        voiceEnabled: false,
        voiceVolume: 1,
        selectedVoice: 'default',
      },
      { current_password: 'OldPass@123', new_password: 'NewPass@456' },
    );

    expect(prisma.employee.update).toHaveBeenCalledTimes(1);
    expect(prisma.refreshToken.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { companyId: 'comp-1', subjectId: 'emp-1', revokedAt: null },
      }),
    );
  });

  it('logs into second company when older company has an inactive or mismatched-password shadow account', async () => {
    jest.spyOn(service as any, 'handleEmployeePostLogin').mockResolvedValue(undefined);
    const passA = await bcrypt.hash('CompanyAPass@1', 10);
    const passB = await bcrypt.hash('CompanyBPass@2', 10);
    prisma.company.findMany.mockResolvedValue([
      { id: 'comp-a', name: 'OldCorp', slug: 'oldcorp', dbName: 'hrms_a', active: true },
      { id: 'comp-b', name: 'NewCorp', slug: 'newcorp', dbName: 'hrms_b', active: true },
    ]);
    prisma.employee.findFirst
      .mockResolvedValueOnce({
        id: 'emp-a',
        name: 'Alice A',
        email: 'alice@gmail.com',
        status: 'inactive',
        passwordHash: passA,
      })
      .mockResolvedValueOnce({
        id: 'emp-b',
        name: 'Alice B',
        email: 'alice@gmail.com',
        status: 'active',
        passwordHash: passB,
      });

    const res = await service.login(
      { email: 'alice@gmail.com', password: 'CompanyBPass@2' },
      '127.0.0.1',
      'Jest',
    );
    expect(res.user.company_slug).toBe('newcorp');
  });

  it('rejects ambiguous multi-company login with same credentials unless company_slug is given', async () => {
    const sharedHash = await bcrypt.hash('SharedPass@123', 10);
    prisma.company.findMany.mockResolvedValue([
      { id: 'comp-a', name: 'OldCorp', slug: 'oldcorp', dbName: 'hrms_a', active: true },
      { id: 'comp-b', name: 'NewCorp', slug: 'newcorp', dbName: 'hrms_b', active: true },
    ]);
    prisma.employee.findFirst
      .mockResolvedValueOnce({
        id: 'emp-a',
        name: 'Alice A',
        email: 'alice@gmail.com',
        status: 'active',
        passwordHash: sharedHash,
      })
      .mockResolvedValueOnce({
        id: 'emp-b',
        name: 'Alice B',
        email: 'alice@gmail.com',
        status: 'active',
        passwordHash: sharedHash,
      });

    await expect(
      service.login({ email: 'alice@gmail.com', password: 'SharedPass@123' }, '127.0.0.1', 'Jest'),
    ).rejects.toThrow(ConflictException);

    prisma.company.findMany.mockResolvedValueOnce([
      { id: 'comp-a', name: 'OldCorp', slug: 'oldcorp', dbName: 'hrms_a', active: true },
      { id: 'comp-b', name: 'NewCorp', slug: 'newcorp', dbName: 'hrms_b', active: true },
    ]);
    prisma.employee.findFirst
      .mockResolvedValueOnce({
        id: 'emp-a',
        name: 'Alice A',
        email: 'alice@gmail.com',
        status: 'active',
        passwordHash: sharedHash,
      })
      .mockResolvedValueOnce({
        id: 'emp-b',
        name: 'Alice B',
        email: 'alice@gmail.com',
        status: 'active',
        passwordHash: sharedHash,
      });

    await expect(
      service.loginWithGoogleEmail('alice@gmail.com', '127.0.0.1', 'Jest'),
    ).rejects.toThrow(ForbiddenException);
  });

  it('runs constant-cost dummy bcrypt verification when email does not exist', async () => {
    prisma.company.findMany.mockResolvedValue([]);

    const startedAt = Date.now();
    await expect(
      service.login({ email: 'nobody@worexa.com', password: 'WrongPassword1' }, '10.0.0.1', 'Jest'),
    ).rejects.toThrow(UnauthorizedException);
    const elapsedMs = Date.now() - startedAt;

    // Cost-12 dummy bcrypt verification takes meaningful CPU time (>> 10ms) rather than failing in <5ms.
    expect(elapsedMs).toBeGreaterThanOrEqual(40);
  });

  it('scopes 5-failure lockout to attacker IP without locking out legitimate users on another IP', async () => {
    jest.spyOn(service as any, 'handleEmployeePostLogin').mockResolvedValue(undefined);
    const passHash = await bcrypt.hash('ValidPass@123', 10);

    // First call: attacker IP (198.51.100.5) hits 5 failures -> 429
    prisma.loginAttempt.count
      .mockResolvedValueOnce(5) // failedIpAttempts
      .mockResolvedValueOnce(5) // failedIpEmailAttempts
      .mockResolvedValueOnce(5); // failedDistributedEmailAttempts

    await expect(
      service.login({ email: 'ceo@worexa.com', password: 'guess' }, '198.51.100.5', 'Jest'),
    ).rejects.toThrow(HttpException);

    // Second call: real CEO on office IP (203.0.113.10) has 0 failures -> succeeds despite attacker's 5 failures
    prisma.loginAttempt.count
      .mockResolvedValueOnce(0) // failedIpAttempts
      .mockResolvedValueOnce(0) // failedIpEmailAttempts
      .mockResolvedValueOnce(5); // failedDistributedEmailAttempts
    prisma.company.findMany.mockResolvedValue([
      { id: 'comp-1', name: 'Worexa', slug: 'worexa', dbName: 'hrms', active: true },
    ]);
    prisma.user.findFirst.mockResolvedValueOnce({
      id: 'ceo-1',
      name: 'CEO',
      email: 'ceo@worexa.com',
      role: 'ceo',
      status: 'active',
      passwordHash: passHash,
    });

    const okRes = await service.login(
      { email: 'ceo@worexa.com', password: 'ValidPass@123' },
      '203.0.113.10',
      'Jest',
    );
    expect(okRes.user.email).toBe('ceo@worexa.com');
  });

  it('under distributed spray (>= 30 failures), blocks unknown IPs while allowing known-good IPs', async () => {
    jest.spyOn(service as any, 'handleEmployeePostLogin').mockResolvedValue(undefined);
    const passHash = await bcrypt.hash('ValidPass@123', 10);

    prisma.loginAttempt.count
      .mockResolvedValueOnce(1)
      .mockResolvedValueOnce(1)
      .mockResolvedValueOnce(32);
    prisma.loginAttempt.findFirst.mockResolvedValueOnce(null);

    await expect(
      service.login({ email: 'ceo@worexa.com', password: 'guess' }, '198.51.100.99', 'Jest'),
    ).rejects.toThrow(HttpException);

    prisma.loginAttempt.count
      .mockResolvedValueOnce(0)
      .mockResolvedValueOnce(0)
      .mockResolvedValueOnce(32);
    prisma.loginAttempt.findFirst.mockResolvedValueOnce({ id: 'known-success' });
    prisma.company.findMany.mockResolvedValue([
      { id: 'comp-1', name: 'Worexa', slug: 'worexa', dbName: 'hrms', active: true },
    ]);
    prisma.user.findFirst.mockResolvedValueOnce({
      id: 'ceo-1',
      name: 'CEO',
      email: 'ceo@worexa.com',
      role: 'ceo',
      status: 'active',
      passwordHash: passHash,
    });

    const okRes = await service.login(
      { email: 'ceo@worexa.com', password: 'ValidPass@123' },
      '203.0.113.10',
      'Jest',
    );
    expect(okRes.user.role).toBe('ceo');
  });

  it('blacklists access JWT JTI on logout and rejects revoked tokens immediately in resolveAuthenticatedActor', async () => {
    jwtService.verifyAsync.mockResolvedValue({
      jti: 'jti-logout-1',
      exp: Math.floor(Date.now() / 1000) + 600,
    });

    await service.logout('raw-refresh-tok', 'raw-access-jwt');

    await expect(
      service.resolveAuthenticatedActor({
        sub: 'emp-1',
        jti: 'jti-logout-1',
        role: 'employee',
        company_id: 'comp-1',
        company_name: 'Worexa',
        company_slug: 'worexa',
        company_db: 'hrms',
      }),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('invalidates previously issued access JWTs immediately after password change', async () => {
    const oldIssuedMs = Date.now() - 1000;
    const oldHash = await bcrypt.hash('OldPass@123', 10);
    prisma.employee.findUnique.mockResolvedValue({ id: 'emp-1', passwordHash: oldHash });
    prisma.employee.update.mockResolvedValue({ id: 'emp-1' });

    await service.changePassword(
      {
        id: 'emp-1',
        name: 'Employee',
        email: 'emp@worexa.com',
        role: 'employee',
        companyId: 'comp-1',
        companyName: 'Worexa',
        companySlug: 'worexa',
        companyDb: 'worexa',
        soundEnabled: false,
        voiceEnabled: false,
        voiceVolume: 1,
        selectedVoice: 'default',
      },
      { current_password: 'OldPass@123', new_password: 'NewPass@456' },
    );

    await expect(
      service.resolveAuthenticatedActor({
        sub: 'emp-1',
        jti: 'jti-before-pwd-change',
        iat_ms: oldIssuedMs,
        role: 'employee',
        company_id: 'comp-1',
        company_name: 'Worexa',
        company_slug: 'worexa',
        company_db: 'hrms',
      }),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('trims new_password consistently and rejects whitespace-padded short passwords on changePassword', async () => {
    const oldHash = await bcrypt.hash('OldPass@123', 10);
    prisma.employee.findUnique.mockResolvedValue({ id: 'emp-1', passwordHash: oldHash });
    prisma.employee.update.mockResolvedValue({ id: 'emp-1' });

    const empActor = {
      id: 'emp-1',
      name: 'Employee',
      email: 'emp@worexa.com',
      role: 'employee' as const,
      companyId: 'comp-1',
      companyName: 'Worexa',
      companySlug: 'worexa',
      companyDb: 'worexa',
      soundEnabled: false,
      voiceEnabled: false,
      voiceVolume: 1,
      selectedVoice: 'default',
    };

    await expect(
      service.changePassword(empActor, {
        current_password: 'OldPass@123',
        new_password: '   abc   ',
      }),
    ).rejects.toThrow(BadRequestException);

    await service.changePassword(empActor, {
      current_password: 'OldPass@123',
      new_password: '  NewPass@789  ',
    });

    const savedHash = prisma.employee.update.mock.calls[0][0].data.passwordHash;
    await expect(bcrypt.compare('NewPass@789', savedHash)).resolves.toBe(true);
  });

  it('does not send Employee Login notification on normal login, and auto-sends Late Check-In Approval after cutoff (including holidays)', async () => {
    prisma.attendanceRecord = { findFirst: jest.fn().mockResolvedValue(null) };
    prisma.holiday = { findFirst: jest.fn().mockResolvedValue({ id: 'hol-1', title: "New Year's Day" }) };
    prisma.leave = { findFirst: jest.fn().mockResolvedValue(null) };
    prisma.companySetting = {
      findUnique: jest.fn().mockResolvedValue({
        value: { late_after: '09:40', checkin_close: '09:40' },
      }),
    };
    prisma.notification = {
      findFirst: jest.fn().mockResolvedValue(null),
      findMany: jest.fn().mockResolvedValue([]),
    };

    const company = { id: 'comp-1', slug: 'worexa' };
    const employee = { id: 'emp-1', name: 'Asha Rao' };

    jest.useFakeTimers();
    try {
      // 09:15 AM IST (03:45 UTC) — normal login window: NO notification to HR/CEO
      jest.setSystemTime(new Date('2026-12-29T03:45:00.000Z'));
      await (service as any).handleEmployeePostLogin(company, employee, {}, 'Mozilla/5.0');
      expect(notifications.notifyHr).not.toHaveBeenCalled();

      // 10:05 AM IST (04:35 UTC) — after cutoff: auto-send Late Check-In Approval request
      jest.setSystemTime(new Date('2026-12-29T04:35:00.000Z'));
      await (service as any).handleEmployeePostLogin(company, employee, {}, 'Mozilla/5.0');
      expect(notifications.notifyHr).toHaveBeenCalledTimes(1);
      expect(notifications.notifyHr).toHaveBeenCalledWith(
        'comp-1',
        'Late Check-In Approval',
        expect.stringContaining('requires late check-in approval'),
        'warning',
        expect.objectContaining({
          eventType: 'attendance_approval.created',
          sourceEmployeeId: 'emp-1',
          check_in_date: '2026-12-29',
          request_number: 1,
          monthly_limit: null,
        }),
      );

      // Verify existing pending check excludes decided and cleared rows
      expect(prisma.notification.findFirst).toHaveBeenCalledWith({
        where: expect.objectContaining({
          companyId: 'comp-1',
          role: 'hr',
          sourceEmployeeId: 'emp-1',
          eventType: 'attendance_approval.created',
          isCleared: false,
          NOT: { message: { contains: ';decision=' } },
        }),
      });
    } finally {
      jest.useRealTimers();
    }
  });
});
