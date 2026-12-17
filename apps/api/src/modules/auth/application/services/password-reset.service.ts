import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as bcrypt from 'bcryptjs';
import * as crypto from 'crypto';
import { PrismaService } from '../../../../infrastructure/database/prisma.service';
import { RedisService } from '../../../../infrastructure/cache/redis.service';
import { MailService } from '../../../../infrastructure/mail/mail.service';
import { AuditService } from '../../../../infrastructure/logging/audit.service';

const OTP_TTL_MS = 10 * 60 * 1000;
const RESET_TOKEN_TTL_MS = 10 * 60 * 1000;
const RATE_WINDOW_MS = 15 * 60 * 1000;
const MAX_REQUESTS_PER_WINDOW = 5;
const RESEND_COOLDOWN_SECONDS = 45;
const MAX_OTP_ATTEMPTS = 5;

import { ApiUserRole, isManagementRole } from '../../../../core/decorators/current-user.decorator';
import {
  hmacSha256Hex,
  resolveServerHmacSecret,
} from '../../../../shared/utils/crypto-token.util';

interface ActiveAccountMatch {
  companyId: string;
  companyName: string;
  subjectId: string;
  role: ApiUserRole;
  name: string;
  email: string;
}

@Injectable()
export class PasswordResetService {
  private readonly logger = new Logger(PasswordResetService.name);
  private readonly fallbackOtpHistory = new Map<string, number[]>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
    private readonly mailService: MailService,
    private readonly audit: AuditService,
    @Optional() private readonly redis?: RedisService,
  ) {}

  private async enforceAndRecordUniversalOtpRateLimit(
    emailLower: string,
    companySlug: string | undefined,
    clientIp: string,
    nowMs: number,
  ): Promise<void> {
    const cleanSlug = companySlug?.trim().toLowerCase();
    const cooldownScope = cleanSlug ? `${emailLower}:slugged` : `${emailLower}:*`;
    if (this.redis) {
      const cooldownKey = `otp:cooldown:${cooldownScope}`;
      const existingCooldown = await this.redis.getJson<{ ts: number }>(cooldownKey);
      if (existingCooldown?.ts) {
        const elapsedSec = Math.floor((nowMs - existingCooldown.ts) / 1000);
        if (elapsedSec < RESEND_COOLDOWN_SECONDS) {
          const wait = RESEND_COOLDOWN_SECONDS - elapsedSec;
          throw new HttpException(
            `Please wait ${wait} seconds before requesting a new code.`,
            HttpStatus.TOO_MANY_REQUESTS,
          );
        }
      }

      const windowKey = `otp:window:${emailLower}`;
      const win = await this.redis.incrWithTtl(
        windowKey,
        Math.ceil(RATE_WINDOW_MS / 1000),
      );
      if (win.count > MAX_REQUESTS_PER_WINDOW) {
        throw new HttpException(
          'Too many password reset requests. Please try again in 15 minutes.',
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }

      const ipWindowKey = `otp:ip:${clientIp}`;
      const ipWin = await this.redis.incrWithTtl(
        ipWindowKey,
        Math.ceil(RATE_WINDOW_MS / 1000),
      );
      if (ipWin.count > MAX_REQUESTS_PER_WINDOW * 4) {
        throw new HttpException(
          'Too many password reset requests. Please try again in 15 minutes.',
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }

      await this.redis.setJson(cooldownKey, { ts: nowMs }, RESEND_COOLDOWN_SECONDS);
      if (cleanSlug) {
        await this.redis.setJson(
          `otp:cooldown:${emailLower}:*`,
          { ts: nowMs },
          RESEND_COOLDOWN_SECONDS,
        );
      }
      return;
    }

    const cutoff = nowMs - RATE_WINDOW_MS;
    const prevAll = (this.fallbackOtpHistory.get(emailLower) || []).filter((t) => t >= cutoff);
    if (prevAll.length >= MAX_REQUESTS_PER_WINDOW) {
      throw new HttpException(
        'Too many password reset requests. Please try again in 15 minutes.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    const prevScope = (this.fallbackOtpHistory.get(cooldownScope) || []).filter((t) => t >= cutoff);
    const lastTs = prevScope[prevScope.length - 1];
    if (lastTs) {
      const elapsedSec = Math.floor((nowMs - lastTs) / 1000);
      if (elapsedSec < RESEND_COOLDOWN_SECONDS) {
        const wait = RESEND_COOLDOWN_SECONDS - elapsedSec;
        throw new HttpException(
          `Please wait ${wait} seconds before requesting a new code.`,
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
    }
    prevAll.push(nowMs);
    this.fallbackOtpHistory.set(emailLower, prevAll);
    prevScope.push(nowMs);
    this.fallbackOtpHistory.set(cooldownScope, prevScope);
    if (cleanSlug) {
      const prevWildcard = (this.fallbackOtpHistory.get(`${emailLower}:*`) || []).filter(
        (t) => t >= cutoff,
      );
      prevWildcard.push(nowMs);
      this.fallbackOtpHistory.set(`${emailLower}:*`, prevWildcard);
    }
  }

  private hashValue(raw: string): string {
    const secret = resolveServerHmacSecret(this.configService, [
      'OTP_HMAC_SECRET',
      'JWT_ACCESS_SECRET',
    ]);
    return hmacSha256Hex(secret, 'password-reset', raw);
  }

  private constantTimeEqualHex(a: string, b: string): boolean {
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));
  }

  private async findActiveAccountsByEmail(
    emailLower: string,
    companySlug?: string,
  ): Promise<ActiveAccountMatch[]> {
    const cleanSlug = companySlug?.trim().toLowerCase();
    if (
      typeof (this.prisma.user as any)?.findMany === 'function' &&
      typeof (this.prisma.employee as any)?.findMany === 'function'
    ) {
      const companyWhere = {
        active: true,
        ...(cleanSlug ? { slug: cleanSlug } : {}),
      };
      const [users, emps] = await Promise.all([
        this.prisma.user.findMany({
          where: { email: emailLower, company: companyWhere },
          include: { company: true },
        }),
        this.prisma.employee.findMany({
          where: { email: emailLower, company: companyWhere },
          include: { company: true },
        }),
      ]);

      const matchesByCompany = new Map<string, ActiveAccountMatch & { createdAt: number }>();
      for (const hrUser of users) {
        if (!hrUser.company || hrUser.status?.toLowerCase() === 'inactive') continue;
        matchesByCompany.set(hrUser.company.id, {
          companyId: hrUser.company.id,
          companyName: hrUser.company.name,
          subjectId: hrUser.id,
          role: hrUser.role?.toLowerCase() === 'ceo' ? 'ceo' : 'hr',
          name: hrUser.name,
          email: hrUser.email,
          createdAt: new Date(hrUser.company.createdAt).getTime(),
        });
      }
      for (const empUser of emps) {
        if (!empUser.company || empUser.status !== 'active') continue;
        if (matchesByCompany.has(empUser.company.id)) continue;
        matchesByCompany.set(empUser.company.id, {
          companyId: empUser.company.id,
          companyName: empUser.company.name,
          subjectId: empUser.id,
          role: 'employee',
          name: empUser.name,
          email: empUser.email,
          createdAt: new Date(empUser.company.createdAt).getTime(),
        });
      }
      return Array.from(matchesByCompany.values())
        .sort((a, b) => a.createdAt - b.createdAt)
        .map(({ createdAt: _createdAt, ...rest }) => rest);
    }

    const companies = await this.prisma.company.findMany({
      where: {
        active: true,
        ...(cleanSlug ? { slug: cleanSlug } : {}),
      },
      orderBy: { createdAt: 'asc' },
    });

    const matches: ActiveAccountMatch[] = [];
    for (const comp of companies) {
      const hrUser = await this.prisma.user.findFirst({
        where: { companyId: comp.id, email: emailLower },
      });
      if (hrUser && hrUser.status?.toLowerCase() !== 'inactive') {
        matches.push({
          companyId: comp.id,
          companyName: comp.name,
          subjectId: hrUser.id,
          role: hrUser.role?.toLowerCase() === 'ceo' ? 'ceo' : 'hr',
          name: hrUser.name,
          email: hrUser.email,
        });
        continue;
      }

      const empUser = await this.prisma.employee.findFirst({
        where: { companyId: comp.id, email: emailLower },
      });
      if (empUser && empUser.status === 'active') {
        matches.push({
          companyId: comp.id,
          companyName: comp.name,
          subjectId: empUser.id,
          role: 'employee',
          name: empUser.name,
          email: empUser.email,
        });
      }
    }

    return matches;
  }

  async requestOtp(email: string, clientIp: string, companySlug?: string) {
    const emailLower = email.trim().toLowerCase();
    const now = new Date();
    const nowMs = now.getTime();
    const windowStart = new Date(nowMs - RATE_WINDOW_MS);

    await this.enforceAndRecordUniversalOtpRateLimit(emailLower, companySlug, clientIp, nowMs);

    const hasCompanySlug = Boolean(companySlug?.trim());
    if (!hasCompanySlug) {
      const [recentCount, latest] = await Promise.all([
        this.prisma.passwordResetOtp.count({
          where: { email: emailLower, createdAt: { gte: windowStart } },
        }),
        this.prisma.passwordResetOtp.findFirst({
          where: { email: emailLower },
          orderBy: { createdAt: 'desc' },
          select: { createdAt: true },
        }),
      ]);

      if (recentCount >= MAX_REQUESTS_PER_WINDOW) {
        throw new HttpException(
          'Too many password reset requests. Please try again in 15 minutes.',
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }

      if (latest) {
        const elapsedSeconds = Math.floor((nowMs - latest.createdAt.getTime()) / 1000);
        if (elapsedSeconds < RESEND_COOLDOWN_SECONDS) {
          const wait = RESEND_COOLDOWN_SECONDS - elapsedSeconds;
          throw new HttpException(
            `Please wait ${wait} seconds before requesting a new code.`,
            HttpStatus.TOO_MANY_REQUESTS,
          );
        }
      }
    }

    const accounts = await this.findActiveAccountsByEmail(emailLower, companySlug);
    const uniformResponse = {
      sent: true,
      expires_in_seconds: Math.floor(OTP_TTL_MS / 1000),
      resend_after_seconds: RESEND_COOLDOWN_SECONDS,
    };

    if (accounts.length !== 1) {
      return uniformResponse;
    }

    const account = accounts[0];

    const otp = String(crypto.randomInt(100000, 1000000));
    const otpHash = this.hashValue(`${emailLower}:${otp}`);
    const expiresAt = new Date(nowMs + OTP_TTL_MS);

    await this.prisma.passwordResetOtp.updateMany({
      where: {
        companyId: account.companyId,
        subjectId: account.subjectId,
        role: account.role,
        usedAt: null,
      },
      data: { usedAt: now },
    });

    const created = await this.prisma.passwordResetOtp.create({
      data: {
        companyId: account.companyId,
        subjectId: account.subjectId,
        role: account.role,
        email: emailLower,
        otpHash,
        expiresAt,
        ipAddress: clientIp,
      },
    });

    try {
      await this.mailService.sendPasswordResetOtpEmail({
        to: account.email,
        name: account.name,
        companyName: account.companyName,
        otp,
        expiresMinutes: Math.floor(OTP_TTL_MS / 60000),
      });
    } catch (err: any) {
      await this.prisma.passwordResetOtp
        .update({ where: { id: created.id }, data: { usedAt: new Date() } })
        .catch(() => undefined);
      // Do not surface upstream mail-delivery errors to callers as an account-existence oracle.
      this.logger.warn(
        `Password reset OTP mail delivery failed for company=${account.companyId}: ${err?.message || err}`,
      );
      return uniformResponse;
    }

    await this.audit.log({
      companyId: account.companyId,
      actorId: account.subjectId,
      actorRole: account.role,
      action: 'auth.password_reset_requested',
      entityType: isManagementRole(account.role) ? 'user' : 'employee',
      entityId: account.subjectId,
      ipAddress: clientIp,
    });

    return uniformResponse;
  }

  async verifyOtp(email: string, otp: string, companySlug?: string) {
    const emailLower = email.trim().toLowerCase();
    const cleanSlug = companySlug?.trim().toLowerCase();
    const otpClean = otp.trim();
    const now = new Date();

    const record = await this.prisma.passwordResetOtp.findFirst({
      where: {
        email: emailLower,
        usedAt: null,
        verifiedAt: null,
        ...(cleanSlug ? { company: { slug: cleanSlug } } : {}),
      },
      orderBy: { createdAt: 'desc' },
    });

    if (!record || record.expiresAt < now) {
      throw new BadRequestException('Invalid or expired verification code.');
    }

    if (record.attempts >= MAX_OTP_ATTEMPTS) {
      await this.prisma.passwordResetOtp.updateMany({
        where: { id: record.id, usedAt: null },
        data: { usedAt: now },
      });
      throw new HttpException(
        'Too many incorrect verification attempts. Please request a new code.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const expectedHash = this.hashValue(`${emailLower}:${otpClean}`);
    const isMatch = this.constantTimeEqualHex(expectedHash, record.otpHash);

    if (!isMatch) {
      const inc = await this.prisma.passwordResetOtp.updateMany({
        where: {
          id: record.id,
          usedAt: null,
          verifiedAt: null,
          attempts: { lt: MAX_OTP_ATTEMPTS },
        },
        data: { attempts: { increment: 1 } },
      });
      if (inc.count === 0) {
        await this.prisma.passwordResetOtp.updateMany({
          where: { id: record.id, usedAt: null, attempts: { gte: MAX_OTP_ATTEMPTS } },
          data: { usedAt: now },
        });
        throw new HttpException(
          'Too many incorrect verification attempts. Please request a new code.',
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
      await this.prisma.passwordResetOtp.updateMany({
        where: { id: record.id, usedAt: null, attempts: { gte: MAX_OTP_ATTEMPTS } },
        data: { usedAt: now },
      });
      throw new BadRequestException('Invalid or expired verification code.');
    }

    const resetToken = crypto.randomBytes(32).toString('hex');
    const resetTokenHash = this.hashValue(`reset:${emailLower}:${resetToken}`);

    const claimedOtp = await this.prisma.passwordResetOtp.updateMany({
      where: {
        id: record.id,
        usedAt: null,
        verifiedAt: null,
        attempts: { lt: MAX_OTP_ATTEMPTS },
      },
      data: {
        resetTokenHash,
        verifiedAt: now,
        expiresAt: new Date(now.getTime() + RESET_TOKEN_TTL_MS),
      },
    });
    if (claimedOtp.count === 0) {
      throw new ConflictException('Verification code has already been used or locked.');
    }

    return {
      verified: true,
      reset_token: resetToken,
      expires_in_seconds: Math.floor(RESET_TOKEN_TTL_MS / 1000),
    };
  }

  async resetPassword(params: {
    email: string;
    resetToken: string;
    newPassword: string;
    clientIp: string;
    companySlug?: string;
  }) {
    const emailLower = params.email.trim().toLowerCase();
    const cleanSlug = params.companySlug?.trim().toLowerCase();
    const now = new Date();
    const resetTokenHash = this.hashValue(`reset:${emailLower}:${params.resetToken.trim()}`);

    const record = await this.prisma.passwordResetOtp.findFirst({
      where: {
        email: emailLower,
        resetTokenHash,
        usedAt: null,
        verifiedAt: { not: null },
        ...(cleanSlug ? { company: { slug: cleanSlug } } : {}),
      },
      include: { company: true },
    });

    if (!record || record.expiresAt < now) {
      throw new BadRequestException(
        'Reset session is invalid or has expired. Please start again.',
      );
    }

    const trimmedPassword = String(params.newPassword || '').trim();
    if (trimmedPassword.length < 8) {
      throw new BadRequestException('New password must be at least 8 non-space characters long.');
    }

    const newHash = await bcrypt.hash(trimmedPassword, 12);

    let recipientName = 'Team Member';
    await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.passwordResetOtp.updateMany({
        where: {
          id: record.id,
          usedAt: null,
          verifiedAt: { not: null },
        },
        data: { usedAt: now },
      });
      if (claimed.count === 0) {
        throw new ConflictException('Reset session has already been used. Please start again.');
      }

      if (isManagementRole(record.role)) {
        const updated = await tx.user.update({
          where: { id: record.subjectId },
          data: { passwordHash: newHash },
          select: { name: true },
        });
        recipientName = updated.name;
      } else {
        const updated = await tx.employee.update({
          where: { id: record.subjectId },
          data: { passwordHash: newHash },
          select: { name: true },
        });
        recipientName = updated.name;
      }

      await tx.refreshToken.updateMany({
        where: {
          companyId: record.companyId,
          subjectId: record.subjectId,
          role: record.role,
          revokedAt: null,
        },
        data: { revokedAt: now },
      });
    });

    await this.redis
      ?.revokeUserTokensIssuedBefore(record.companyId, record.subjectId, 86400)
      .catch(() => undefined);

    await this.audit.log({
      companyId: record.companyId,
      actorId: record.subjectId,
      actorRole: record.role,
      action: 'auth.password_reset_completed',
      entityType: isManagementRole(record.role) ? 'user' : 'employee',
      entityId: record.subjectId,
      ipAddress: params.clientIp,
    });

    await this.mailService.sendPasswordResetConfirmationEmail({
      to: record.email,
      name: recipientName,
      companyName: record.company?.name || 'Worexa HRMS',
    });

    return { reset: true };
  }
}
