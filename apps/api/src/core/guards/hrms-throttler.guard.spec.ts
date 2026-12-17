import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { ThrottlerException } from '@nestjs/throttler';
import { HrmsThrottlerGuard } from './hrms-throttler.guard';
import { extractClientIp } from '../utils/client-ip.util';

class TestableHrmsThrottlerGuard extends HrmsThrottlerGuard {
  resolveTracker(req: Record<string, any>) {
    return this.getTracker(req);
  }

  triggerLimit(context: ExecutionContext, detail: any) {
    return this.throwThrottlingException(context, detail);
  }
}

describe('HrmsThrottlerGuard & extractClientIp anti-spoofing', () => {
  let guard: TestableHrmsThrottlerGuard;
  const origCf = process.env.TRUST_CLOUDFLARE;
  const origReal = process.env.TRUST_X_REAL_IP;

  beforeEach(() => {
    delete process.env.TRUST_CLOUDFLARE;
    delete process.env.TRUST_X_REAL_IP;
    const storage: any = { increment: jest.fn() };
    guard = new TestableHrmsThrottlerGuard({ throttlers: [] }, storage, new Reflector());
  });

  afterEach(() => {
    process.env.TRUST_CLOUDFLARE = origCf;
    process.env.TRUST_X_REAL_IP = origReal;
  });

  it('ignores spoofed proxy headers by default and relies on verified req.ip / socket peer', () => {
    expect(
      extractClientIp({
        headers: {
          'cf-connecting-ip': '1.2.3.4',
          'x-real-ip': '5.6.7.8',
          'x-forwarded-for': '9.9.9.9',
        },
        ip: '::ffff:198.51.100.44',
        socket: { remoteAddress: '::ffff:198.51.100.44' },
      }),
    ).toBe('198.51.100.44');

    expect(
      extractClientIp({
        headers: { 'x-forwarded-for': 'evil-injection' },
        ip: 'invalid-ip',
        socket: { remoteAddress: '203.0.113.10' },
      }),
    ).toBe('203.0.113.10');

    expect(extractClientIp({})).toBe('127.0.0.1');
  });

  it('honors CF-Connecting-IP only when TRUST_CLOUDFLARE=true AND TCP peer is a trusted proxy', () => {
    process.env.TRUST_CLOUDFLARE = 'true';

    // Direct public internet client trying to spoof CF-Connecting-IP -> blocked!
    expect(
      extractClientIp({
        headers: { 'cf-connecting-ip': '8.8.8.8' },
        ip: '203.0.113.77',
        socket: { remoteAddress: '203.0.113.77' },
      }),
    ).toBe('203.0.113.77');

    // Trusted local/private proxy forwarding real client IP -> accepted!
    expect(
      extractClientIp({
        headers: { 'cf-connecting-ip': '198.51.100.12' },
        ip: '127.0.0.1',
        socket: { remoteAddress: '127.0.0.1' },
      }),
    ).toBe('198.51.100.12');
  });

  it('normalizes IPv6 addresses to /64 prefix to prevent host-bit rotation bypass', async () => {
    const t1 = await guard.resolveTracker({ ip: '2001:db8:abcd:1::10' });
    const t2 = await guard.resolveTracker({ ip: '2001:db8:abcd:1::9999' });
    expect(t1).toBe('ip:2001:0db8:abcd:0001::/64');
    expect(t1).toBe(t2);
  });

  it('tracks authenticated requests by user id and falls back to verified client IP', async () => {
    await expect(
      guard.resolveTracker({ user: { id: 'emp-42' }, ip: '192.0.2.1' }),
    ).resolves.toBe('user:emp-42');

    await expect(
      guard.resolveTracker({
        headers: { 'cf-connecting-ip': '1.1.1.1' },
        ip: '198.51.100.20',
      }),
    ).resolves.toBe('ip:198.51.100.20');
  });

  it('extracts per-user tracker from verified JWT even before JwtAuthGuard populates req.user', async () => {
    const jwt = new JwtService({ secret: 'throttle-test-secret' });
    const validToken = await jwt.signAsync({ sub: 'emp-99' });
    (guard as any).jwtService = jwt;
    (guard as any).configService = { get: () => 'throttle-test-secret' };

    await expect(
      guard.resolveTracker({
        cookies: { hrms_token: validToken },
        ip: '198.51.100.50',
      }),
    ).resolves.toBe('user:emp-99');

    await expect(
      guard.resolveTracker({
        headers: { authorization: 'Bearer invalid.tampered.jwt' },
        ip: '198.51.100.50',
      }),
    ).resolves.toBe('ip:198.51.100.50');
  });

  it('sets Retry-After header and throws descriptive ThrottlerException on breach', async () => {
    const setHeader = jest.fn();
    const ctx = {
      switchToHttp: () => ({
        getRequest: () => ({}),
        getResponse: () => ({ header: setHeader }),
      }),
    } as unknown as ExecutionContext;

    await expect(
      guard.triggerLimit(ctx, {
        ttl: 60000,
        limit: 25,
        totalHits: 26,
        timeToExpire: 42,
        timeToBlockExpire: 42,
        isBlocked: true,
        key: 'k',
        tracker: 'ip:127.0.0.1',
      }),
    ).rejects.toThrow(
      new ThrottlerException('Too many requests. Please wait 42 seconds and try again.'),
    );

    expect(setHeader).toHaveBeenCalledWith('Retry-After', 42);
  });
});
