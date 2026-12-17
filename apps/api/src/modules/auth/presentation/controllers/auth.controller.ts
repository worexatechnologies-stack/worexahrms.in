import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Post,
  Put,
  Query,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { ConfigService } from '@nestjs/config';
import * as crypto from 'crypto';
import { Request, Response } from 'express';
import { AuthService } from '../../application/services/auth.service';
import { GoogleAuthService } from '../../application/services/google-auth.service';
import { PasswordResetService } from '../../application/services/password-reset.service';
import {
  ChangePasswordDto,
  ForgotPasswordRequestOtpDto,
  GoogleCallbackQueryDto,
  LoginDto,
  ResetPasswordWithTokenDto,
  UpdatePreferencesDto,
  VerifyPasswordResetOtpDto,
} from '../../application/dto/auth.dto';
import { Public } from '../../../../core/decorators/public.decorator';
import {
  AuthenticatedUser,
  CurrentUser,
} from '../../../../core/decorators/current-user.decorator';
import { extractClientIp } from '../../../../core/utils/client-ip.util';
import { ok } from '../../../../shared/utils/response.util';

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly googleAuthService: GoogleAuthService,
    private readonly passwordResetService: PasswordResetService,
    private readonly configService: ConfigService,
  ) {}

  private cookieOptions(maxAgeMs: number, httpOnly = true) {
    const isProd = this.configService.get<string>('NODE_ENV') === 'production';
    const secure =
      this.configService.get<string>('COOKIE_SECURE') === 'true' || isProd;
    const sameSiteRaw = (
      this.configService.get<string>('COOKIE_SAMESITE') || 'lax'
    ).toLowerCase() as 'lax' | 'strict' | 'none';
    const validSameSite =
      sameSiteRaw === 'strict' || sameSiteRaw === 'none' || sameSiteRaw === 'lax'
        ? sameSiteRaw
        : 'lax';
    const sameSite = validSameSite === 'none' && !secure ? 'lax' : validSameSite;

    return {
      httpOnly,
      secure,
      sameSite,
      path: '/',
      maxAge: maxAgeMs,
    };
  }

  private setSessionCookies(res: Response, accessToken: string, refreshToken: string) {
    const accessTtlMs = 15 * 60 * 1000;
    const csrfToken = crypto.randomBytes(24).toString('hex');
    res.cookie('hrms_token', accessToken, this.cookieOptions(accessTtlMs, true));
    res.cookie(
      'hrms_token_exp',
      String(Date.now() + accessTtlMs),
      this.cookieOptions(accessTtlMs, false),
    );
    res.cookie(
      'hrms_refresh_token',
      refreshToken,
      this.cookieOptions(30 * 24 * 60 * 60 * 1000, true),
    );
    res.cookie('hrms_csrf_token', csrfToken, this.cookieOptions(30 * 24 * 60 * 60 * 1000, false));
  }

  private clearSessionCookies(res: Response) {
    res.clearCookie('hrms_token', this.cookieOptions(0, true));
    res.clearCookie('hrms_token_exp', this.cookieOptions(0, false));
    res.clearCookie('hrms_refresh_token', this.cookieOptions(0, true));
    res.clearCookie('hrms_csrf_token', this.cookieOptions(0, false));
  }

  @Public()
  @Throttle({ default: { limit: 25, ttl: 60000 } })
  @Post('login')
  async login(
    @Body() dto: LoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const ip = extractClientIp(req);
    const ua = String(req.headers['user-agent'] || '');
    const result = await this.authService.login(dto, ip, ua);

    this.setSessionCookies(res, result.accessToken, result.refreshToken);
    return ok({ user: result.user });
  }

  @Public()
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  @Get('google')
  googleLogin(@Res() res: Response) {
    const { authorizationUrl, signedContextCookie } =
      this.googleAuthService.createAuthorizationRequest();
    const isProd = this.configService.get<string>('NODE_ENV') === 'production';
    const secure = this.configService.get<string>('COOKIE_SECURE') === 'true' || isProd;

    res.setHeader('Cache-Control', 'no-store');
    res.cookie('hrms_oauth_state', signedContextCookie, {
      httpOnly: true,
      secure,
      sameSite: 'lax',
      path: '/',
      maxAge: 10 * 60 * 1000,
    });
    return res.redirect(authorizationUrl);
  }

  @Public()
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  @Get('google/callback')
  async googleCallback(
    @Query() query: GoogleCallbackQueryDto,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const { code, state, error: oauthError } = query;
    const webOrigin = this.googleAuthService.getWebOrigin();
    const signedContextCookie =
      typeof req.cookies?.hrms_oauth_state === 'string'
        ? req.cookies.hrms_oauth_state
        : undefined;
    const isProd = this.configService.get<string>('NODE_ENV') === 'production';
    const secure = this.configService.get<string>('COOKIE_SECURE') === 'true' || isProd;

    res.setHeader('Cache-Control', 'no-store');
    res.clearCookie('hrms_oauth_state', {
      httpOnly: true,
      secure,
      sameSite: 'lax',
      path: '/',
    });

    if (oauthError) {
      return res.redirect(`${webOrigin}/login?oauth_error=cancelled`);
    }

    const oauthCtx = this.googleAuthService.verifyContextCookie(signedContextCookie, state);
    if (!code || !oauthCtx) {
      return res.redirect(`${webOrigin}/login?oauth_error=invalid_state`);
    }

    try {
      const ip = extractClientIp(req);
      const ua = String(req.headers['user-agent'] || '');
      const result = await this.googleAuthService.exchangeCodeAndAuthenticate(
        {
          code,
          codeVerifier: oauthCtx.codeVerifier,
          expectedNonce: oauthCtx.nonce,
        },
        ip,
        ua,
      );
      this.setSessionCookies(res, result.accessToken, result.refreshToken);
      return res.redirect(`${webOrigin}${result.role === 'ceo' ? '/ceo-dashboard' : '/'}`);
    } catch (err: any) {
      const codeParam =
        err?.message === 'no_account' ||
        err?.message === 'inactive' ||
        err?.message === 'unverified_email' ||
        err?.message === 'multiple_tenants' ||
        err?.message === 'oauth_timeout'
          ? err.message
          : 'oauth_failed';
      return res.redirect(`${webOrigin}/login?oauth_error=${encodeURIComponent(codeParam)}`);
    }
  }

  @Public()
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @Post('refresh')
  async refresh(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    try {
      const result = await this.authService.refresh(req.cookies?.hrms_refresh_token);
      this.setSessionCookies(res, result.accessToken, result.refreshToken);
      return ok({ refreshed: true }, 'Token refreshed.');
    } catch (err) {
      if (err instanceof UnauthorizedException || err instanceof ForbiddenException) {
        this.clearSessionCookies(res);
      }
      throw err;
    }
  }

  @Public()
  @Post('logout')
  async logout(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const authHeader = String(req.headers.authorization || '');
    const bearer = /^Bearer\s+(\S+)$/i.test(authHeader)
      ? authHeader.replace(/^Bearer\s+/i, '').trim()
      : undefined;
    const cookieToken =
      typeof req.cookies?.hrms_token === 'string' && req.cookies.hrms_token.trim()
        ? req.cookies.hrms_token.trim()
        : undefined;
    const rawAccessToken = cookieToken || bearer;

    await this.authService.logout(req.cookies?.hrms_refresh_token, rawAccessToken);
    this.clearSessionCookies(res);
    return ok(null, 'Logged out.');
  }

  @ApiBearerAuth()
  @Get('me')
  async getMe(@CurrentUser() user: AuthenticatedUser) {
    return ok(await this.authService.getMe(user));
  }

  @ApiBearerAuth()
  @Put('me')
  async updateMe(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdatePreferencesDto,
  ) {
    return ok(await this.authService.updatePreferences(user, dto));
  }

  @ApiBearerAuth()
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @Post('change-password')
  async changePassword(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: ChangePasswordDto,
  ) {
    await this.authService.changePassword(user, dto);
    return ok(null, 'Password updated successfully.');
  }

  @Public()
  @Throttle({ default: { limit: 8, ttl: 60000 } })
  @Post('forgot-password/request-otp')
  async requestPasswordResetOtp(
    @Body() dto: ForgotPasswordRequestOtpDto,
    @Req() req: Request,
  ) {
    const ip = extractClientIp(req);
    const data = await this.passwordResetService.requestOtp(dto.email, ip, dto.company_slug);
    return ok(
      data,
      'If an active account is registered with this email, a 6-digit verification code has been sent.',
    );
  }

  @Public()
  @Throttle({ default: { limit: 15, ttl: 60000 } })
  @Post('forgot-password/verify-otp')
  async verifyPasswordResetOtp(@Body() dto: VerifyPasswordResetOtpDto) {
    const data = await this.passwordResetService.verifyOtp(dto.email, dto.otp, dto.company_slug);
    return ok(data, 'Verification code confirmed. You may now set a new password.');
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @Post('forgot-password/reset-password')
  async resetPasswordWithToken(
    @Body() dto: ResetPasswordWithTokenDto,
    @Req() req: Request,
  ) {
    const ip = extractClientIp(req);
    const data = await this.passwordResetService.resetPassword({
      email: dto.email,
      resetToken: dto.reset_token,
      newPassword: dto.new_password,
      clientIp: ip,
      companySlug: dto.company_slug,
    });
    return ok(data, 'Password reset successfully. You can now sign in.');
  }
}
