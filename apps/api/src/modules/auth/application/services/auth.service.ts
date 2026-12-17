import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import * as bcrypt from 'bcryptjs';
import * as crypto from 'crypto';
import {
  DEFAULT_GEOFENCE_RADIUS_METERS,
  DEFAULT_OFFICE_LOCATION,
} from '@hrms/shared';
import { evaluateOfficeGeofence } from '@hrms/shared-utils';
import { PrismaService } from '../../../../infrastructure/database/prisma.service';
import { RedisService } from '../../../../infrastructure/cache/redis.service';
import { NotificationsService } from '../../../notifications/application/services/notifications.service';
import { AuditService } from '../../../../infrastructure/logging/audit.service';
import { AuthenticatedUser, ApiUserRole, isManagementRole } from '../../../../core/decorators/current-user.decorator';
import {
  parseIstDateTime,
  timeIstString,
  toPublicAvatarPath,
  todayIstString,
} from '../../../../shared/utils/response.util';
import { getMonthlyLateCheckinQuota } from '../../../../shared/utils/late-checkin-quota.util';
import {
  ChangePasswordDto,
  LoginDto,
  UpdatePreferencesDto,
} from '../dto/auth.dto';

const DUMMY_BCRYPT_HASH = bcrypt.hashSync(crypto.randomBytes(32).toString('hex'), 12);

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
    @Optional() private readonly redis?: RedisService,
  ) {}

  async verifyAndMaybeRehashPassword(
    plain: string,
    storedHash: string,
    onRehash: (newHash: string) => Promise<void>,
  ): Promise<boolean> {
    if (!storedHash) {
      await bcrypt.compare(plain, DUMMY_BCRYPT_HASH);
      return false;
    }
    // PHP password_hash uses $2y$ prefix; bcryptjs handles $2b$ / $2a$ / $2y$.
    const normalizedHash = storedHash.startsWith('$2y$')
      ? `$2b$${storedHash.slice(4)}`
      : storedHash;
    const valid = await bcrypt.compare(plain, normalizedHash);
    if (valid && storedHash.startsWith('$2y$')) {
      const upgraded = await bcrypt.hash(plain, 12);
      await onRehash(upgraded).catch(() => undefined);
    }
    return valid;
  }

  private parseDeviceSummary(userAgent = ''): string {
    for (const kw of ['Android', 'iPhone', 'iPad', 'Windows', 'Mac', 'Linux']) {
      if (userAgent.toLowerCase().includes(kw.toLowerCase())) {
        return `${kw} device`;
      }
    }
    return 'Unknown device';
  }

  private resolveUserTableRole(dbRole?: string | null): 'hr' | 'ceo' {
    return dbRole?.toLowerCase() === 'ceo' ? 'ceo' : 'hr';
  }

  private async issueTokens(payload: {
    id: string;
    name: string;
    email: string;
    role: ApiUserRole;
    companyId: string;
    companyDb: string;
    companyName: string;
    companySlug: string;
  }) {
    const claims = {
      sub: payload.id,
      jti: crypto.randomUUID(),
      iat_ms: Date.now(),
      email: payload.email,
      name: payload.name,
      role: payload.role,
      company_id: payload.companyId,
      company_db: payload.companyDb,
      company_name: payload.companyName,
      company_slug: payload.companySlug,
    };

    const accessToken = await this.jwtService.signAsync(claims, {
      secret: this.configService.get<string>('JWT_ACCESS_SECRET'),
      expiresIn: (this.configService.get<string>('JWT_ACCESS_EXPIRES_IN') || '15m') as any,
    });

    const rawRefresh = crypto.randomBytes(48).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(rawRefresh).digest('hex');
    const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

    await this.prisma.refreshToken.create({
      data: {
        companyId: payload.companyId,
        subjectId: payload.id,
        role: payload.role,
        tokenHash,
        expiresAt,
      },
    });

    return { accessToken, refreshToken: rawRefresh };
  }

  async login(dto: LoginDto, clientIp: string, userAgent: string) {
    const emailLower = dto.email.trim().toLowerCase();
    const password = dto.password.trim();
    const timeLimit = new Date(Date.now() - 15 * 60 * 1000);

    const [failedIpAttempts, failedIpEmailAttempts, failedDistributedEmailAttempts] =
      await Promise.all([
        this.prisma.loginAttempt.count({
          where: { ip: clientIp, success: false, createdAt: { gte: timeLimit } },
        }),
        this.prisma.loginAttempt.count({
          where: { email: emailLower, ip: clientIp, success: false, createdAt: { gte: timeLimit } },
        }),
        this.prisma.loginAttempt.count({
          where: { email: emailLower, success: false, createdAt: { gte: timeLimit } },
        }),
      ]);

    if (failedIpAttempts >= 25) {
      throw new HttpException(
        'Too many failed login attempts from this network. Please try again later.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    if (failedIpEmailAttempts >= 5) {
      throw new HttpException(
        'Too many failed login attempts from this network. Please try again in 15 minutes.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    if (failedDistributedEmailAttempts >= 30) {
      const knownGoodIp = await this.prisma.loginAttempt.findFirst({
        where: { email: emailLower, ip: clientIp, success: true },
        select: { id: true },
      });
      if (!knownGoodIp) {
        throw new HttpException(
          'Too many failed login attempts. Please try again later.',
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
    }

    const candidates = await this.findAccountsByEmail(emailLower, dto.company_slug);

    if (candidates.length === 0) {
      // Constant-cost bcrypt work equalizes response timing against email enumeration.
      await bcrypt.compare(password, DUMMY_BCRYPT_HASH);
      await this.prisma.loginAttempt.create({
        data: { ip: clientIp, email: emailLower, success: false },
      });
      throw new UnauthorizedException('Invalid credentials.');
    }

    const activeMatches: Array<{
      company: any;
      role: ApiUserRole;
      record: any;
      hrUser: any;
      empUser: any;
    }> = [];
    let matchedInactiveCandidate: { companyId: string; role: ApiUserRole } | null = null;

    for (const c of candidates) {
      const role: ApiUserRole =
        c.empUser && !c.hrUser ? 'employee' : this.resolveUserTableRole(c.hrUser?.role);
      const record = role === 'employee' ? c.empUser : c.hrUser;
      const isInactive =
        role === 'employee'
          ? Boolean(record.status && record.status !== 'active')
          : record.status?.toLowerCase() === 'inactive';

      const okPass = await this.verifyAndMaybeRehashPassword(
        password,
        record.passwordHash,
        async (newHash) => {
          if (role === 'employee') {
            await this.prisma.employee.update({
              where: { id: record.id },
              data: { passwordHash: newHash },
            });
          } else {
            await this.prisma.user.update({
              where: { id: record.id },
              data: { passwordHash: newHash },
            });
          }
        },
      );

      if (!okPass) continue;

      if (isInactive) {
        matchedInactiveCandidate = { companyId: c.company.id, role };
        continue;
      }

      activeMatches.push({
        company: c.company,
        role,
        record,
        hrUser: c.hrUser,
        empUser: c.empUser,
      });
    }

    if (activeMatches.length === 0) {
      if (matchedInactiveCandidate) {
        await this.prisma.loginAttempt.create({
          data: {
            companyId: matchedInactiveCandidate.companyId,
            ip: clientIp,
            email: emailLower,
            success: false,
            reason: 'account_inactive',
          },
        });
        throw new ForbiddenException(
          matchedInactiveCandidate.role === 'employee'
            ? 'Your employee account has been deactivated. Please contact HR.'
            : 'Your account has been deactivated. Please contact support.',
        );
      }

      await this.prisma.loginAttempt.create({
        data: {
          companyId: candidates.length === 1 ? candidates[0].company.id : undefined,
          ip: clientIp,
          email: emailLower,
          success: false,
        },
      });
      throw new UnauthorizedException('Invalid credentials.');
    }

    if (activeMatches.length > 1) {
      throw new ConflictException(
        'Multiple company workspaces match these credentials. Please specify company_slug to sign in.',
      );
    }

    const { company: matchedCompany, role, record, empUser } = activeMatches[0];

    const { accessToken, refreshToken } = await this.issueTokens({
      id: record.id,
      name: record.name,
      email: record.email,
      role,
      companyId: matchedCompany.id,
      companyDb: matchedCompany.dbName,
      companyName: matchedCompany.name,
      companySlug: matchedCompany.slug,
    });

    await this.prisma.loginAttempt.create({
      data: {
        companyId: matchedCompany.id,
        ip: clientIp,
        email: emailLower,
        success: true,
      },
    });

    if (role === 'employee') {
      await this.handleEmployeePostLogin(matchedCompany, empUser, dto, userAgent);
    }

    await this.audit.log({
      companyId: matchedCompany.id,
      actorId: record.id,
      actorRole: role,
      action: 'auth.login',
      entityType: isManagementRole(role) ? 'user' : 'employee',
      entityId: record.id,
      ipAddress: clientIp,
    });

    return {
      accessToken,
      refreshToken,
      user: {
        id: record.id,
        name: record.name,
        email: record.email,
        role,
        company_name: matchedCompany.name,
        company_slug: matchedCompany.slug,
        profile_image: toPublicAvatarPath(record.id, record.profileImage, record.updatedAt),
        sound_enabled: record.soundEnabled ?? true,
        voice_enabled: record.voiceEnabled ?? true,
        voice_volume: Number(record.voiceVolume ?? 0.8),
        selected_voice: record.selectedVoice ?? '',
      },
    };
  }

  private async findAccountsByEmail(emailLower: string, companySlug?: string) {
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
      const byCompany = new Map<string, { company: any; hrUser: any; empUser: any }>();
      for (const u of users) {
        if (!u.company) continue;
        byCompany.set(u.company.id, { company: u.company, hrUser: u, empUser: null });
      }
      for (const emp of emps) {
        if (!emp.company) continue;
        const existing = byCompany.get(emp.company.id);
        if (existing) {
          existing.empUser = emp;
        } else {
          byCompany.set(emp.company.id, { company: emp.company, hrUser: null, empUser: emp });
        }
      }
      return Array.from(byCompany.values()).sort(
        (a, b) => new Date(a.company.createdAt).getTime() - new Date(b.company.createdAt).getTime(),
      );
    }

    const companies = await this.prisma.company.findMany({
      where: {
        active: true,
        ...(cleanSlug ? { slug: cleanSlug } : {}),
      },
      orderBy: { createdAt: 'asc' },
    });

    const matches: Array<{ company: (typeof companies)[number]; hrUser: any; empUser: any }> = [];
    for (const comp of companies) {
      const [u, emp] = await Promise.all([
        this.prisma.user.findFirst({
          where: { companyId: comp.id, email: emailLower },
        }),
        this.prisma.employee.findFirst({
          where: { companyId: comp.id, email: emailLower },
        }),
      ]);
      if (u || emp) {
        matches.push({ company: comp, hrUser: u, empUser: emp });
      }
    }
    return matches;
  }

  async loginWithGoogleEmail(
    email: string,
    clientIp: string,
    userAgent: string,
    companySlug?: string,
  ) {
    const emailLower = email.trim().toLowerCase();
    const candidates = await this.findAccountsByEmail(emailLower, companySlug);

    if (candidates.length === 0) {
      await this.prisma.loginAttempt.create({
        data: { ip: clientIp, email: emailLower, success: false, reason: 'google_no_account' },
      });
      throw new UnauthorizedException('no_account');
    }

    const activeCandidates = candidates.filter((c) => {
      const role: ApiUserRole =
        c.empUser && !c.hrUser ? 'employee' : this.resolveUserTableRole(c.hrUser?.role);
      const record = role === 'employee' ? c.empUser : c.hrUser;
      return role === 'employee'
        ? !(record.status && record.status !== 'active')
        : record.status?.toLowerCase() !== 'inactive';
    });

    if (activeCandidates.length === 0) {
      await this.prisma.loginAttempt.create({
        data: {
          companyId: candidates[0].company.id,
          ip: clientIp,
          email: emailLower,
          success: false,
          reason: 'account_inactive',
        },
      });
      throw new ForbiddenException('inactive');
    }

    if (activeCandidates.length > 1) {
      throw new ForbiddenException('multiple_tenants');
    }

    const { company: matchedCompany, hrUser, empUser } = activeCandidates[0];
    const role: ApiUserRole = empUser && !hrUser ? 'employee' : this.resolveUserTableRole(hrUser?.role);
    const record = role === 'employee' ? empUser : hrUser;

    const { accessToken, refreshToken } = await this.issueTokens({
      id: record.id,
      name: record.name,
      email: record.email,
      role,
      companyId: matchedCompany.id,
      companyDb: matchedCompany.dbName,
      companyName: matchedCompany.name,
      companySlug: matchedCompany.slug,
    });

    await this.prisma.loginAttempt.create({
      data: {
        companyId: matchedCompany.id,
        ip: clientIp,
        email: emailLower,
        success: true,
        reason: 'google_oauth',
      },
    });

    if (role === 'employee') {
      await this.handleEmployeePostLogin(matchedCompany, empUser, {}, userAgent);
    }

    await this.audit.log({
      companyId: matchedCompany.id,
      actorId: record.id,
      actorRole: role,
      action: 'auth.login_google',
      entityType: isManagementRole(role) ? 'user' : 'employee',
      entityId: record.id,
      ipAddress: clientIp,
    });

    return { accessToken, refreshToken, role, email: record.email };
  }

  private async handleEmployeePostLogin(
    company: { id: string; slug: string },
    employee: any,
    dto: Partial<LoginDto>,
    userAgent: string,
  ): Promise<void> {
    const now = new Date();
    const today = todayIstString(now);
    const nowStr = timeIstString(now);
    const nowTs = now.getTime();
    const device = this.parseDeviceSummary(userAgent);
    const safeUa = String(userAgent || '').slice(0, 500);
    const dedupeKey = `${employee.id}_${today.replace(/-/g, '')}`;

    const rawLat = dto.lat !== undefined && dto.lat !== null ? Number(dto.lat) : NaN;
    const rawLng = dto.lng !== undefined && dto.lng !== null ? Number(dto.lng) : NaN;
    const rawAcc =
      dto.accuracy !== undefined && dto.accuracy !== null && String(dto.accuracy) !== ''
        ? Number(dto.accuracy)
        : NaN;
    const coordsValid =
      Number.isFinite(rawLat) &&
      Number.isFinite(rawLng) &&
      rawLat >= -90 &&
      rawLat <= 90 &&
      rawLng >= -180 &&
      rawLng <= 180 &&
      !(rawLat === 0 && rawLng === 0) &&
      (Number.isNaN(rawAcc) || (Number.isFinite(rawAcc) && rawAcc >= 0 && rawAcc <= 5000));
    const safeLat = coordsValid ? rawLat : 0;
    const safeLng = coordsValid ? rawLng : 0;
    const safeAccuracy =
      coordsValid && Number.isFinite(rawAcc) ? Math.round(rawAcc) : '';

    await this.notifications.notifyHr(
      company.id,
      'Employee Login',
      `${employee.name} logged in.`,
      'info',
      {
        eventId: `login:${dedupeKey}:success`,
        eventType: 'employee_login.created',
        sourceEmployeeId: employee.id,
        speakText: `${employee.name} has logged in.`,
        login_date: today,
        login_time: nowStr,
        lat: safeLat,
        lng: safeLng,
        accuracy: safeAccuracy,
        device,
        user_agent: safeUa,
      },
    );

    if (company.slug === 'viyana') return;

    const todayDate = new Date(`${today}T00:00:00.000Z`);
    const [existingAtt, holiday, attSetting] = await Promise.all([
      this.prisma.attendanceRecord.findFirst({
        where: { companyId: company.id, employeeId: employee.id, date: todayDate },
      }),
      this.prisma.holiday?.findFirst?.({
        where: { companyId: company.id, date: todayDate },
        select: { id: true },
      }),
      this.prisma.companySetting?.findUnique?.({
        where: { companyId_key: { companyId: company.id, key: 'attendance_settings' } },
      }),
    ]);

    if (holiday) return;

    const val = (
      attSetting?.value && typeof attSetting.value === 'object' ? attSetting.value : {}
    ) as Record<string, any>;
    const lateAfterHm =
      typeof val.late_after === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(val.late_after)
        ? val.late_after
        : '09:40';
    const checkinCloseHm =
      typeof val.checkin_close === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(val.checkin_close)
        ? val.checkin_close
        : '09:40';
    const lateAfterTs = parseIstDateTime(today, `${lateAfterHm}:00`).getTime();
    const checkinCloseTs = parseIstDateTime(today, `${checkinCloseHm}:00`).getTime();

    if (nowTs > checkinCloseTs) {
      if (!existingAtt?.checkIn) {
        const existingNotice = await this.prisma.notification.findFirst({
          where: {
            companyId: company.id,
            role: 'hr',
            sourceEmployeeId: employee.id,
            eventType: 'attendance_approval.created',
            metadata: { path: ['check_in_date'], equals: today },
          },
        });
        if (!existingNotice) {
          const quota = await getMonthlyLateCheckinQuota(
            this.prisma,
            company.id,
            employee.id,
            today,
          );
          if (quota.used < quota.limit) {
            const nextRequestNumber = quota.used + 1;
            await this.notifications.notifyHr(
              company.id,
              'Late Check-In Approval',
              `${employee.name} logged in after the check-in deadline (Request ${nextRequestNumber}/${quota.limit}). Approval is required.`,
              'warning',
              {
                eventId: `attendance_approval:${employee.id}:${today}:${nextRequestNumber}:created`,
                eventType: 'attendance_approval.created',
                sourceEmployeeId: employee.id,
                sourceRequestId: `${employee.id}:${today}:${nextRequestNumber}`,
                speakText: `${employee.name} requires late check-in approval.`,
                check_in_date: today,
                check_in_time: nowStr,
                request_number: nextRequestNumber,
                monthly_limit: quota.limit,
                lat: safeLat,
                lng: safeLng,
                accuracy: safeAccuracy,
                device,
                user_agent: safeUa,
              },
            );
            await this.redis?.invalidateCompanyDashboard(company.id);
          }
        }
      }
      return;
    }

    if (nowTs >= lateAfterTs && nowTs <= checkinCloseTs && !existingAtt) {
      const activeWfh = await this.prisma.wfhRequest.findFirst({
        where: {
          companyId: company.id,
          employeeId: employee.id,
          status: 'approved',
          startDate: { lte: todayDate },
          endDate: { gte: todayDate },
        },
      });

      let allowAutoCheckin = Boolean(activeWfh);
      if (!allowAutoCheckin && dto.lat !== undefined && dto.lng !== undefined) {
        const lat = Number(dto.lat);
        const lng = Number(dto.lng);
        let accuracyOk = true;
        if (dto.accuracy !== undefined && dto.accuracy !== null && String(dto.accuracy) !== '') {
          const acc = Number(dto.accuracy);
          accuracyOk = Number.isFinite(acc) && acc >= 0 && acc <= 5000;
        }
        if (
          accuracyOk &&
          Number.isFinite(lat) &&
          Number.isFinite(lng) &&
          lat >= -90 &&
          lat <= 90 &&
          lng >= -180 &&
          lng <= 180 &&
          !(lat === 0 && lng === 0)
        ) {
          const officeLocations =
            Array.isArray(val.office_locations) && val.office_locations.length > 0
              ? val.office_locations
              : [{ ...DEFAULT_OFFICE_LOCATION }];
          const radius =
            Number(val.geofence_radius_meters) > 0 && Number(val.geofence_radius_meters) <= 5000
              ? Number(val.geofence_radius_meters)
              : DEFAULT_GEOFENCE_RADIUS_METERS;
          allowAutoCheckin = evaluateOfficeGeofence(lat, lng, officeLocations, radius).withinGeofence;
        }
      }

      if (!allowAutoCheckin) {
        return;
      }

      await this.prisma.attendanceRecord
        .create({
          data: {
            companyId: company.id,
            employeeId: employee.id,
            date: todayDate,
            checkIn: nowStr,
            status: 'late',
            lateMinutes: Math.max(1, Math.ceil((nowTs - lateAfterTs) / 60000)),
            mode: activeWfh ? 'wfh' : 'office',
            workMode: activeWfh ? 'wfh' : 'office',
            wfhRequestId: activeWfh?.id ?? null,
            checkinLat: dto.lat ? Number(dto.lat) : null,
            checkinLng: dto.lng ? Number(dto.lng) : null,
            checkinAccuracy: dto.accuracy !== undefined ? String(dto.accuracy).slice(0, 50) : null,
            checkinDevice: device,
            checkinUserAgent: safeUa,
            activeActivityType: 'working',
            clockInAt: now,
            lastResumedAt: now,
            isCheckedIn: true,
            isCheckedOut: false,
            requiredWorkSeconds: 28800,
          },
        })
        .catch(() => undefined);
    }
  }

  async refresh(rawRefreshToken: string | undefined) {
    if (!rawRefreshToken) throw new UnauthorizedException('Refresh token missing.');
    const tokenHash = crypto.createHash('sha256').update(rawRefreshToken).digest('hex');

    const stored = await this.prisma.refreshToken.findUnique({ where: { tokenHash } });
    if (!stored) {
      throw new UnauthorizedException('Invalid or expired refresh token.');
    }

    const now = new Date();
    if (stored.revokedAt) {
      // Reuse of a rotated/revoked token indicates potential theft; revoke all active sessions for this user.
      await this.prisma.refreshToken
        .updateMany({
          where: {
            companyId: stored.companyId,
            subjectId: stored.subjectId,
            revokedAt: null,
          },
          data: { revokedAt: now },
        })
        .catch(() => undefined);
      await this.redis
        ?.revokeUserTokensIssuedBefore(stored.companyId, stored.subjectId, 86400)
        .catch(() => undefined);
      throw new UnauthorizedException('Invalid or expired refresh token.');
    }

    if (stored.expiresAt < now) {
      throw new UnauthorizedException('Invalid or expired refresh token.');
    }

    const consumed = await this.prisma.refreshToken.updateMany({
      where: { id: stored.id, revokedAt: null },
      data: { revokedAt: now },
    });
    if (consumed.count === 0) {
      throw new UnauthorizedException('Invalid or expired refresh token.');
    }

    const company = await this.prisma.company.findUnique({ where: { id: stored.companyId } });
    if (!company || !company.active) throw new UnauthorizedException('Company not found.');

    if (isManagementRole(stored.role)) {
      const user = await this.prisma.user.findFirst({
        where: { id: stored.subjectId, companyId: stored.companyId },
      });
      if (!user || user.status?.toLowerCase() === 'inactive') {
        throw new UnauthorizedException('Account unavailable.');
      }
      return this.issueTokens({
        id: user.id,
        name: user.name,
        email: user.email,
        role: this.resolveUserTableRole(user.role),
        companyId: company.id,
        companyDb: company.dbName,
        companyName: company.name,
        companySlug: company.slug,
      });
    }

    const emp = await this.prisma.employee.findFirst({
      where: { id: stored.subjectId, companyId: stored.companyId },
    });
    if (!emp || emp.status !== 'active') {
      throw new UnauthorizedException('Account unavailable.');
    }
    return this.issueTokens({
      id: emp.id,
      name: emp.name,
      email: emp.email,
      role: 'employee',
      companyId: company.id,
      companyDb: company.dbName,
      companyName: company.name,
      companySlug: company.slug,
    });
  }

  async logout(rawRefreshToken?: string, rawAccessToken?: string) {
    if (rawRefreshToken) {
      const tokenHash = crypto.createHash('sha256').update(rawRefreshToken).digest('hex');
      try {
        await this.prisma.refreshToken.updateMany({
          where: { tokenHash, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      } catch {
        // Ignore missing/already revoked refresh tokens on logout
      }
    }

    if (rawAccessToken && this.redis) {
      try {
        const claims = await this.jwtService.verifyAsync<{
          jti?: string;
          exp?: number;
        }>(rawAccessToken, {
          secret: this.configService.get<string>('JWT_ACCESS_SECRET'),
        });
        if (claims?.jti) {
          const remaining = claims.exp
            ? Math.max(60, Math.ceil(claims.exp - Date.now() / 1000))
            : 900;
          await this.redis.blacklistAccessTokenJti(claims.jti, remaining);
        }
      } catch {
        // Ignore invalid/expired access tokens on logout
      }
    }
  }

  async getMe(user: AuthenticatedUser) {
    return {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      company_name: user.companyName,
      company_slug: user.companySlug,
      profile_image: toPublicAvatarPath(user.id, user.profileImage),
      branch: user.branch ?? null,
      sound_enabled: user.soundEnabled,
      voice_enabled: user.voiceEnabled,
      voice_volume: user.voiceVolume,
      selected_voice: user.selectedVoice,
    };
  }

  async updatePreferences(user: AuthenticatedUser, dto: UpdatePreferencesDto) {
    const data: Record<string, unknown> = {};
    if (dto.sound_enabled !== undefined) data.soundEnabled = Boolean(dto.sound_enabled);
    if (dto.voice_enabled !== undefined) data.voiceEnabled = Boolean(dto.voice_enabled);
    if (dto.voice_volume !== undefined) data.voiceVolume = Number(dto.voice_volume);
    if (dto.selected_voice !== undefined) data.selectedVoice = String(dto.selected_voice).trim();

    if (Object.keys(data).length > 0) {
      if (isManagementRole(user.role)) {
        await this.prisma.user.update({ where: { id: user.id }, data });
      } else {
        await this.prisma.employee.update({ where: { id: user.id }, data });
      }
      await this.redis?.invalidateAuthActor(user.companyId, user.id).catch(() => undefined);
    }

    return {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      company_name: user.companyName,
      company_slug: user.companySlug,
      profile_image: toPublicAvatarPath(user.id, user.profileImage),
      branch: user.branch ?? null,
      sound_enabled: (data.soundEnabled as boolean | undefined) ?? user.soundEnabled,
      voice_enabled: (data.voiceEnabled as boolean | undefined) ?? user.voiceEnabled,
      voice_volume: (data.voiceVolume as number | undefined) ?? user.voiceVolume,
      selected_voice: (data.selectedVoice as string | undefined) ?? user.selectedVoice,
    };
  }

  async changePassword(user: AuthenticatedUser, dto: ChangePasswordDto) {
    const record =
      isManagementRole(user.role)
        ? await this.prisma.user.findUnique({ where: { id: user.id } })
        : await this.prisma.employee.findUnique({ where: { id: user.id } });
    if (!record) throw new UnauthorizedException('User not found.');

    const trimmedNewPassword = String(dto.new_password || '').trim();
    if (trimmedNewPassword.length < 8) {
      throw new BadRequestException('New password must be at least 8 non-space characters.');
    }

    const valid = await this.verifyAndMaybeRehashPassword(
      dto.current_password,
      record.passwordHash,
      async () => undefined,
    );
    if (!valid) throw new BadRequestException('Current password is incorrect.');

    const newHash = await bcrypt.hash(trimmedNewPassword, 12);
    const now = new Date();
    if (isManagementRole(user.role)) {
      await this.prisma.user.update({ where: { id: user.id }, data: { passwordHash: newHash } });
    } else {
      await this.prisma.employee.update({ where: { id: user.id }, data: { passwordHash: newHash } });
    }

    await this.prisma.refreshToken.updateMany({
      where: {
        companyId: user.companyId,
        subjectId: user.id,
        revokedAt: null,
      },
      data: { revokedAt: now },
    });
    await this.redis
      ?.revokeUserTokensIssuedBefore(user.companyId, user.id, 86400)
      .catch(() => undefined);

    await this.audit.log({
      companyId: user.companyId,
      actorId: user.id,
      actorRole: user.role,
      action: 'auth.change_password',
      entityType: isManagementRole(user.role) ? 'user' : 'employee',
      entityId: user.id,
    });
  }

  async resolveAuthenticatedActor(claims: {
    sub: string;
    jti?: string;
    iat?: number;
    iat_ms?: number;
    role: ApiUserRole;
    company_id: string;
    company_name: string;
    company_slug: string;
    company_db: string;
  }): Promise<AuthenticatedUser> {
    if (this.redis) {
      if (await this.redis.isAccessTokenJtiBlacklisted(claims.jti)) {
        throw new UnauthorizedException('Session has been logged out.');
      }
      if (
        await this.redis.isUserTokenIssuedBeforeRevocation(
          claims.company_id,
          claims.sub,
          claims.iat,
          claims.iat_ms,
        )
      ) {
        throw new UnauthorizedException('Session invalidated. Please sign in again.');
      }
    }

    const actorCacheKey = `auth:actor:${claims.company_id}:${claims.sub}`;
    const cachedActor = await this.redis?.getJson<AuthenticatedUser>(actorCacheKey).catch(() => null);
    if (cachedActor && cachedActor.id === claims.sub && cachedActor.companyId === claims.company_id) {
      return cachedActor;
    }

    if (isManagementRole(claims.role)) {
      const user = await this.prisma.user.findFirst({
        where: { id: claims.sub, companyId: claims.company_id },
        include: { company: true },
      });
      if (!user) throw new UnauthorizedException('Authentication required.');
      if (user.company && !user.company.active) {
        throw new ForbiddenException('Organization account is inactive.');
      }
      if (user.status?.toLowerCase() === 'inactive') {
        throw new ForbiddenException(
          'Your account has been deactivated. Please contact support.',
        );
      }

      const actor: AuthenticatedUser = {
        id: user.id,
        legacyMongoId: user.legacyMongoId,
        name: user.name,
        email: user.email,
        role: this.resolveUserTableRole(user.role),
        companyId: user.companyId,
        companyName: user.company?.name ?? claims.company_name,
        companySlug: user.company?.slug ?? claims.company_slug,
        companyDb: user.company?.dbName ?? claims.company_db,
        branch: user.branch,
        department: user.department,
        profileImage: user.profileImage,
        soundEnabled: user.soundEnabled,
        voiceEnabled: user.voiceEnabled,
        voiceVolume: user.voiceVolume,
        selectedVoice: user.selectedVoice ?? '',
      };
      await this.redis?.setJson(actorCacheKey, actor, 45).catch(() => undefined);
      return actor;
    }

    const emp = await this.prisma.employee.findFirst({
      where: { id: claims.sub, companyId: claims.company_id },
      include: { company: true },
    });
    if (!emp) throw new UnauthorizedException('Authentication required.');
    if (emp.company && !emp.company.active) {
      throw new ForbiddenException('Organization account is inactive.');
    }
    if (emp.status !== 'active') {
      throw new ForbiddenException(
        'Your employee account has been deactivated. Please contact HR.',
      );
    }

    const actor: AuthenticatedUser = {
      id: emp.id,
      legacyMongoId: emp.legacyMongoId,
      name: emp.name,
      email: emp.email,
      role: 'employee',
      companyId: emp.companyId,
      companyName: emp.company?.name ?? claims.company_name,
      companySlug: emp.company?.slug ?? claims.company_slug,
      companyDb: emp.company?.dbName ?? claims.company_db,
      branch: emp.branch,
      department: emp.department,
      profileImage: emp.profileImage,
      soundEnabled: emp.soundEnabled,
      voiceEnabled: emp.voiceEnabled,
      voiceVolume: emp.voiceVolume,
      selectedVoice: emp.selectedVoice ?? '',
    };
    await this.redis?.setJson(actorCacheKey, actor, 45).catch(() => undefined);
    return actor;
  }
}
