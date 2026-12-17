import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { CsrfGuard } from './csrf.guard';

function makeContext(req: Record<string, any>): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => req,
    }),
  } as unknown as ExecutionContext;
}

describe('CsrfGuard', () => {
  const guard = new CsrfGuard();
  const originalCors = process.env.CORS_ORIGIN;

  beforeEach(() => {
    process.env.CORS_ORIGIN = 'http://localhost:3000,https://app.worexa.com';
  });

  afterEach(() => {
    process.env.CORS_ORIGIN = originalCors;
  });

  it('allows safe GET/HEAD/OPTIONS requests unconditionally', () => {
    expect(
      guard.canActivate(
        makeContext({ method: 'GET', cookies: { hrms_token: 'jwt' }, headers: {} }),
      ),
    ).toBe(true);
  });

  it('allows unauthenticated or Bearer-only mutations without session cookies', () => {
    expect(
      guard.canActivate(
        makeContext({
          method: 'POST',
          cookies: {},
          headers: { authorization: 'Bearer tok' },
        }),
      ),
    ).toBe(true);
  });

  it('blocks simple cross-site form POSTs lacking X-Requested-With / X-CSRF-Token', () => {
    expect(() =>
      guard.canActivate(
        makeContext({
          method: 'POST',
          cookies: { hrms_token: 'jwt', hrms_csrf_token: 'csrf-123' },
          headers: { origin: 'https://evil.example', host: 'api.worexa.com' },
        }),
      ),
    ).toThrow(ForbiddenException);

    expect(() =>
      guard.canActivate(
        makeContext({
          method: 'POST',
          cookies: { hrms_token: 'jwt' },
          headers: { origin: 'https://app.worexa.com', host: 'api.worexa.com' },
        }),
      ),
    ).toThrow(ForbiddenException);
  });

  it('blocks untrusted Origin or mismatched X-CSRF-Token even with X-Requested-With', () => {
    expect(() =>
      guard.canActivate(
        makeContext({
          method: 'PUT',
          cookies: { hrms_token: 'jwt', hrms_csrf_token: 'csrf-123' },
          headers: {
            origin: 'https://attacker.com',
            host: 'api.worexa.com',
            'x-requested-with': 'XMLHttpRequest',
            'x-csrf-token': 'csrf-123',
          },
        }),
      ),
    ).toThrow(ForbiddenException);

    expect(() =>
      guard.canActivate(
        makeContext({
          method: 'DELETE',
          cookies: { hrms_token: 'jwt', hrms_csrf_token: 'csrf-123' },
          headers: {
            origin: 'https://app.worexa.com',
            host: 'api.worexa.com',
            'x-requested-with': 'XMLHttpRequest',
            'x-csrf-token': 'wrong-tok',
          },
        }),
      ),
    ).toThrow(ForbiddenException);

    // X-Requested-With alone must NOT bypass hrms_csrf_token verification when the CSRF cookie is present
    expect(() =>
      guard.canActivate(
        makeContext({
          method: 'POST',
          cookies: { hrms_token: 'jwt', hrms_csrf_token: 'csrf-123' },
          headers: {
            origin: 'https://app.worexa.com',
            host: 'api.worexa.com',
            'x-requested-with': 'XMLHttpRequest',
          },
        }),
      ),
    ).toThrow(ForbiddenException);

    // Cookie-authenticated mutations without Origin or Referer must be rejected
    expect(() =>
      guard.canActivate(
        makeContext({
          method: 'POST',
          cookies: { hrms_token: 'jwt', hrms_csrf_token: 'csrf-123' },
          headers: {
            host: 'api.worexa.com',
            'x-csrf-token': 'csrf-123',
          },
        }),
      ),
    ).toThrow(ForbiddenException);
  });

  it('allows trusted origin mutations with valid double-submit X-CSRF-Token cookie parity', () => {
    expect(
      guard.canActivate(
        makeContext({
          method: 'POST',
          url: '/api/v1/employees',
          cookies: { hrms_token: 'jwt', hrms_csrf_token: 'csrf-123' },
          headers: {
            origin: 'https://app.worexa.com',
            host: 'api.worexa.com',
            'x-requested-with': 'XMLHttpRequest',
            'x-csrf-token': 'csrf-123',
          },
        }),
      ),
    ).toBe(true);

    expect(
      guard.canActivate(
        makeContext({
          method: 'POST',
          url: '/api/v1/auth/refresh',
          cookies: { hrms_refresh_token: 'rt', hrms_csrf_token: 'csrf-123' },
          headers: {
            origin: 'https://api.worexa.com',
            host: 'api.worexa.com',
            'x-csrf-token': 'csrf-123',
          },
        }),
      ),
    ).toBe(true);
  });

  it('rejects authenticated mutations and /auth/refresh when hrms_csrf_token cookie is missing even with X-Requested-With', () => {
    expect(() =>
      guard.canActivate(
        makeContext({
          method: 'POST',
          url: '/api/v1/employees',
          cookies: { hrms_token: 'jwt' },
          headers: {
            origin: 'https://api.worexa.com',
            host: 'api.worexa.com',
            'x-requested-with': 'XMLHttpRequest',
          },
        }),
      ),
    ).toThrow(ForbiddenException);

    expect(() =>
      guard.canActivate(
        makeContext({
          method: 'POST',
          url: '/api/v1/auth/refresh',
          cookies: { hrms_refresh_token: 'rt' },
          headers: {
            origin: 'https://api.worexa.com',
            host: 'api.worexa.com',
            'x-requested-with': 'XMLHttpRequest',
          },
        }),
      ),
    ).toThrow(ForbiddenException);
  });

  it('permits stale-cookie pre-auth login/logout from trusted origin with X-Requested-With while still validating csrf cookie if present', () => {
    expect(
      guard.canActivate(
        makeContext({
          method: 'POST',
          url: '/api/v1/auth/login',
          cookies: { hrms_refresh_token: 'stale-rt' },
          headers: {
            origin: 'https://app.worexa.com',
            host: 'api.worexa.com',
            'x-requested-with': 'XMLHttpRequest',
          },
        }),
      ),
    ).toBe(true);

    expect(() =>
      guard.canActivate(
        makeContext({
          method: 'POST',
          url: '/api/v1/auth/login',
          cookies: { hrms_refresh_token: 'stale-rt', hrms_csrf_token: 'csrf-123' },
          headers: {
            origin: 'https://app.worexa.com',
            host: 'api.worexa.com',
            'x-requested-with': 'XMLHttpRequest',
          },
        }),
      ),
    ).toThrow(ForbiddenException);
  });
});
