import { ExecutionContext, Inject, Injectable, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import {
  ThrottlerException,
  ThrottlerGuard,
  type ThrottlerLimitDetail,
} from '@nestjs/throttler';
import { extractClientIp } from '../utils/client-ip.util';

/**
 * Custom rate-limiting guard that extracts proxy-aware client IPs,
 * tracks authenticated actors cleanly (using `req.user` or verified access JWT
 * even when running ahead of JwtAuthGuard), and sets explicit Retry-After headers.
 */
@Injectable()
export class HrmsThrottlerGuard extends ThrottlerGuard {
  @Optional()
  @Inject(JwtService)
  private readonly jwtService?: JwtService;

  @Optional()
  @Inject(ConfigService)
  private readonly configService?: ConfigService;

  private extractBearerOrCookieToken(req: Record<string, any>): string | null {
    const cookieToken = req?.cookies?.hrms_token;
    if (typeof cookieToken === 'string' && cookieToken.trim()) {
      return cookieToken.trim();
    }
    const authHeader = req?.headers?.authorization;
    if (typeof authHeader === 'string' && /^Bearer\s+(\S+)$/i.test(authHeader)) {
      return authHeader.replace(/^Bearer\s+/i, '').trim();
    }
    return null;
  }

  protected async getTracker(req: Record<string, any>): Promise<string> {
    const userId = req?.user?.id || req?.user?.userId || req?.user?.sub;
    if (userId) {
      return `user:${String(userId)}`;
    }

    const token = this.extractBearerOrCookieToken(req);
    const secret = this.configService?.get<string>('JWT_ACCESS_SECRET');
    if (token && secret && this.jwtService) {
      try {
        const claims = await this.jwtService.verifyAsync<{ sub?: string }>(token, {
          secret,
        });
        if (claims?.sub) {
          return `user:${String(claims.sub)}`;
        }
      } catch {
        // Invalid/expired tokens must still fall back to IP-based throttling
      }
    }

    return `ip:${extractClientIp(req)}`;
  }

  protected async getErrorMessage(
    _context: ExecutionContext,
    throttlerLimitDetail: ThrottlerLimitDetail,
  ): Promise<string> {
    const waitSeconds = Math.max(
      1,
      throttlerLimitDetail.timeToBlockExpire || throttlerLimitDetail.timeToExpire || 60,
    );
    return `Too many requests. Please wait ${waitSeconds} second${waitSeconds === 1 ? '' : 's'} and try again.`;
  }

  protected async throwThrottlingException(
    context: ExecutionContext,
    throttlerLimitDetail: ThrottlerLimitDetail,
  ): Promise<void> {
    const { res } = this.getRequestResponse(context);
    const waitSeconds = Math.max(
      1,
      throttlerLimitDetail.timeToBlockExpire || throttlerLimitDetail.timeToExpire || 60,
    );
    this.setResponseHeader(res, 'Retry-After', waitSeconds);
    const message = await this.getErrorMessage(context, throttlerLimitDetail);
    throw new ThrottlerException(message);
  }
}
