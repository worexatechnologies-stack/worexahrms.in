import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import * as crypto from 'crypto';
import type { Request } from 'express';
import { getSecurityConfig, isCorsOriginAllowed } from '../../config/security.config';

const SAFE_HTTP_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

// Pre-auth credential/invite/logout routes do not grant session privileges via
// cookies; allowing them with trusted Origin/Referer + X-Requested-With when a
// stale HttpOnly cookie lacks hrms_csrf_token prevents permanent login lockout.
const PRE_AUTH_AND_LOGOUT_PATHS = new Set([
  '/api/v1/auth/login',
  '/auth/login',
  '/api/v1/auth/logout',
  '/auth/logout',
  '/api/v1/auth/forgot-password/request-otp',
  '/auth/forgot-password/request-otp',
  '/api/v1/auth/forgot-password/verify-otp',
  '/auth/forgot-password/verify-otp',
  '/api/v1/auth/forgot-password/reset-password',
  '/auth/forgot-password/reset-password',
  '/api/v1/onboarding/claim-invite',
  '/onboarding/claim-invite',
  '/api/v1/onboarding/complete-password-setup',
  '/onboarding/complete-password-setup',
]);

function constantTimeEqual(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  return crypto.timingSafeEqual(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));
}

function normalizeRequestPath(req: Request): string {
  const raw = String((req as any).path || req.originalUrl || req.url || '').split('?')[0];
  return raw.replace(/\/+$/, '').toLowerCase() || '/';
}

/**
 * Strict defense-in-depth CSRF protection for cookie-authenticated mutations:
 * 1. Ignores safe read-only HTTP methods (GET/HEAD/OPTIONS).
 * 2. Skips when no session cookies are present (unauthenticated or pure Bearer token clients).
 * 3. Rejects mismatched/untrusted Origin or Referer headers against allowedOrigins / request host.
 * 4. Consistently enforces double-submit `hrms_csrf_token` cookie == `X-CSRF-Token` header parity
 *    for all authenticated mutations and `/auth/refresh` (only allowing pre-auth/logout routes
 *    with a trusted Origin + `X-Requested-With: XMLHttpRequest` when no CSRF cookie exists).
 */
@Injectable()
export class CsrfGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<Request>();
    const method = String(req?.method || 'GET').toUpperCase();
    if (SAFE_HTTP_METHODS.has(method)) {
      return true;
    }

    const cookies = (req as any).cookies || {};
    const hasSessionCookie = Boolean(cookies.hrms_token || cookies.hrms_refresh_token);
    if (!hasSessionCookie) {
      return true;
    }

    const security = getSecurityConfig();
    const rawHost =
      typeof (req as any).get === 'function'
        ? (req as any).get('host')
        : req.headers?.host;
    const rawHostStr = Array.isArray(rawHost) ? rawHost[0] : String(rawHost || '');
    if (rawHostStr.includes(',') || /[\s@\\/]/.test(rawHostStr)) {
      throw new ForbiddenException('CSRF validation failed: invalid Host header.');
    }
    const requestHost = rawHostStr.trim().toLowerCase();

    const originHeader = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
    const refererHeader =
      typeof req.headers.referer === 'string' ? req.headers.referer.trim() : '';

    let sourceOrigin = originHeader;
    if (refererHeader) {
      let refererOrigin = '';
      try {
        refererOrigin = new URL(refererHeader).origin;
      } catch {
        throw new ForbiddenException('CSRF validation failed: invalid Referer header.');
      }
      if (
        originHeader &&
        originHeader.replace(/\/+$/, '').toLowerCase() !== refererOrigin.toLowerCase()
      ) {
        throw new ForbiddenException(
          'CSRF validation failed: conflicting Origin and Referer headers.',
        );
      }
      if (!sourceOrigin) sourceOrigin = refererOrigin;
    }

    if (!sourceOrigin || sourceOrigin === 'null') {
      throw new ForbiddenException('CSRF validation failed: missing Origin or Referer header.');
    }

    const normalizedSource = sourceOrigin.replace(/\/+$/, '');
    let sourceUrl: URL;
    try {
      sourceUrl = new URL(normalizedSource);
    } catch {
      throw new ForbiddenException('CSRF validation failed: invalid Origin header.');
    }
    if (sourceUrl.protocol !== 'http:' && sourceUrl.protocol !== 'https:') {
      throw new ForbiddenException('CSRF validation failed: unsupported Origin protocol.');
    }
    const sourceHost = sourceUrl.host.toLowerCase();

    const sameHost = Boolean(requestHost && sourceHost === requestHost);
    const allowedByCors = isCorsOriginAllowed(normalizedSource, security.allowedOrigins);
    if (!sameHost && !allowedByCors) {
      throw new ForbiddenException('CSRF validation failed: untrusted request origin.');
    }

    const csrfCookie =
      typeof cookies.hrms_csrf_token === 'string' ? cookies.hrms_csrf_token.trim() : '';
    const csrfHeader = String(req.headers['x-csrf-token'] || '').trim();
    const requestedWith = String(req.headers['x-requested-with'] || '').trim();

    if (csrfCookie) {
      if (!csrfHeader || !constantTimeEqual(csrfCookie, csrfHeader)) {
        throw new ForbiddenException('CSRF validation failed: missing or invalid CSRF token.');
      }
      return true;
    }

    const requestPath = normalizeRequestPath(req);
    if (PRE_AUTH_AND_LOGOUT_PATHS.has(requestPath) && requestedWith === 'XMLHttpRequest') {
      return true;
    }

    throw new ForbiddenException('CSRF validation failed: missing double-submit CSRF cookie.');
  }
}
