import {
  Injectable,
  Logger,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as crypto from 'crypto';
import {
  hmacSha256Hex,
  resolveServerHmacSecret,
} from '../../../../shared/utils/crypto-token.util';
import { AuthService } from './auth.service';

interface GoogleTokenResponse {
  access_token?: string;
  id_token?: string;
  error?: string;
  error_description?: string;
}

interface GoogleUserInfo {
  email?: string;
  email_verified?: boolean;
  name?: string;
  sub?: string;
}

interface GoogleIdTokenHeader {
  alg?: string;
  kid?: string;
  typ?: string;
}

interface GoogleIdTokenClaims {
  iss?: string;
  aud?: string | string[];
  azp?: string;
  sub?: string;
  email?: string;
  email_verified?: boolean;
  nonce?: string;
  exp?: number;
  iat?: number;
}

interface GoogleJwk extends crypto.JsonWebKey {
  kid?: string;
  alg?: string;
  use?: string;
}

interface SignedOAuthContext {
  state: string;
  nonce: string;
  codeVerifier: string;
  exp: number;
}

export interface ExchangeOAuthParams {
  code: string;
  codeVerifier: string;
  expectedNonce: string;
}

const DEFAULT_OAUTH_TIMEOUT_MS = 8000;
const JWKS_CACHE_TTL_MS = 5 * 60 * 1000;
const OAUTH_CONTEXT_TTL_MS = 10 * 60 * 1000;
const GOOGLE_ISSUERS = new Set(['https://accounts.google.com', 'accounts.google.com']);

@Injectable()
export class GoogleAuthService {
  private readonly logger = new Logger(GoogleAuthService.name);
  private cachedJwks: { keys: GoogleJwk[]; fetchedAt: number } | null = null;

  constructor(
    private readonly configService: ConfigService,
    private readonly authService: AuthService,
  ) {}

  private getOAuthConfig() {
    const clientId = this.configService.get<string>('GOOGLE_CLIENT_ID')?.trim() || '';
    const clientSecret = this.configService.get<string>('GOOGLE_CLIENT_SECRET')?.trim() || '';
    const port = this.configService.get<string>('PORT') || '4000';
    const callbackUrl =
      this.configService.get<string>('GOOGLE_CALLBACK_URL')?.trim() ||
      `http://localhost:${port}/api/v1/auth/google/callback`;
    const webUrl = (
      this.configService.get<string>('WEB_URL')?.trim() || 'http://localhost:3000'
    ).replace(/\/+$/, '');
    const rawTimeout = Number(this.configService.get<string>('OAUTH_FETCH_TIMEOUT_MS'));
    const timeoutMs = Number.isFinite(rawTimeout)
      ? Math.min(15000, Math.max(1000, rawTimeout))
      : DEFAULT_OAUTH_TIMEOUT_MS;

    return { clientId, clientSecret, callbackUrl, webUrl, timeoutMs };
  }

  getWebOrigin(): string {
    return this.getOAuthConfig().webUrl;
  }

  private getContextHmacSecret(): string {
    return resolveServerHmacSecret(this.configService, ['JWT_ACCESS_SECRET']);
  }

  private constantTimeEqualStrings(a: unknown, b: unknown): boolean {
    if (typeof a !== 'string' || typeof b !== 'string' || a.length === 0) {
      return false;
    }
    const bufA = Buffer.from(a, 'utf8');
    const bufB = Buffer.from(b, 'utf8');
    if (bufA.length !== bufB.length) {
      return false;
    }
    return crypto.timingSafeEqual(bufA, bufB);
  }

  private async fetchWithTimeout(
    url: string,
    init: RequestInit,
    timeoutMs: number,
  ): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await fetch(url, {
        ...init,
        signal: controller.signal,
      });
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        this.logger.warn(`Google OAuth upstream request timed out after ${timeoutMs}ms: ${url}`);
        throw new ServiceUnavailableException('oauth_timeout');
      }
      this.logger.warn(`Google OAuth upstream network error (${url}): ${err?.message || err}`);
      throw new ServiceUnavailableException('oauth_failed');
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Generates cryptographic `state`, OIDC `nonce`, PKCE `code_verifier`/`code_challenge` (S256),
   * and an HMAC-signed HttpOnly context cookie value + Google authorization URL.
   */
  createAuthorizationRequest(): { authorizationUrl: string; signedContextCookie: string } {
    const state = crypto.randomBytes(24).toString('base64url');
    const nonce = crypto.randomBytes(24).toString('base64url');
    const codeVerifier = crypto.randomBytes(32).toString('base64url');
    const codeChallenge = crypto.createHash('sha256').update(codeVerifier).digest('base64url');

    const payloadObj: SignedOAuthContext = {
      state,
      nonce,
      codeVerifier,
      exp: Date.now() + OAUTH_CONTEXT_TTL_MS,
    };
    const encodedPayload = Buffer.from(JSON.stringify(payloadObj), 'utf8').toString('base64url');
    const sig = hmacSha256Hex(this.getContextHmacSecret(), 'google_oauth_ctx', encodedPayload);

    return {
      authorizationUrl: this.buildAuthorizationUrl({ state, nonce, codeChallenge }),
      signedContextCookie: `${encodedPayload}.${sig}`,
    };
  }

  /**
   * Verifies the HMAC signature, expiry, PKCE verifier, OIDC nonce, and constant-time state match.
   */
  verifyContextCookie(
    signedCookie: string | undefined,
    callbackState: string | undefined,
  ): { nonce: string; codeVerifier: string } | null {
    if (!signedCookie || typeof signedCookie !== 'string') {
      return null;
    }
    const dotIdx = signedCookie.indexOf('.');
    if (dotIdx <= 0 || dotIdx === signedCookie.length - 1) {
      return null;
    }
    const encodedPayload = signedCookie.slice(0, dotIdx);
    const providedSig = signedCookie.slice(dotIdx + 1);
    const expectedSig = hmacSha256Hex(
      this.getContextHmacSecret(),
      'google_oauth_ctx',
      encodedPayload,
    );
    if (!this.constantTimeEqualStrings(providedSig, expectedSig)) {
      return null;
    }

    try {
      const parsed = JSON.parse(
        Buffer.from(encodedPayload, 'base64url').toString('utf8'),
      ) as Partial<SignedOAuthContext>;

      if (
        typeof parsed.exp !== 'number' ||
        Date.now() > parsed.exp ||
        typeof parsed.nonce !== 'string' ||
        parsed.nonce.length < 16 ||
        typeof parsed.codeVerifier !== 'string' ||
        parsed.codeVerifier.length < 32
      ) {
        return null;
      }

      if (!this.constantTimeEqualStrings(callbackState, parsed.state)) {
        return null;
      }

      return { nonce: parsed.nonce, codeVerifier: parsed.codeVerifier };
    } catch {
      return null;
    }
  }

  buildAuthorizationUrl(paramsInput: {
    state: string;
    nonce: string;
    codeChallenge: string;
  }): string {
    const { clientId, clientSecret, callbackUrl } = this.getOAuthConfig();
    if (!clientId || !clientSecret) {
      throw new ServiceUnavailableException(
        'Google OAuth is not configured on the server.',
      );
    }

    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: callbackUrl,
      response_type: 'code',
      scope: 'openid email profile',
      state: paramsInput.state,
      nonce: paramsInput.nonce,
      code_challenge: paramsInput.codeChallenge,
      code_challenge_method: 'S256',
      prompt: 'select_account',
      access_type: 'online',
    });

    return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
  }

  private async getGoogleJwk(kid: string, timeoutMs: number): Promise<GoogleJwk | null> {
    const now = Date.now();
    if (this.cachedJwks && now - this.cachedJwks.fetchedAt < JWKS_CACHE_TTL_MS) {
      const hit = this.cachedJwks.keys.find((k) => k.kid === kid && k.kty === 'RSA');
      if (hit) return hit;
    }

    // Refresh JWKS (also handles key rotation when kid wasn't found in cache)
    const jwksRes = await this.fetchWithTimeout(
      'https://www.googleapis.com/oauth2/v3/certs',
      { method: 'GET' },
      timeoutMs,
    );
    if (!jwksRes.ok) {
      throw new UnauthorizedException('oauth_failed');
    }
    const jwksBody = (await jwksRes.json().catch(() => null)) as { keys?: GoogleJwk[] } | null;
    const keys = Array.isArray(jwksBody?.keys) ? jwksBody.keys : [];
    this.cachedJwks = { keys, fetchedAt: Date.now() };
    return keys.find((k) => k.kid === kid && k.kty === 'RSA') ?? null;
  }

  private decodeBase64UrlJson<T>(segment: string): T {
    return JSON.parse(Buffer.from(segment, 'base64url').toString('utf8')) as T;
  }

  private async verifyIdToken(
    idToken: string,
    clientId: string,
    expectedNonce: string,
    timeoutMs: number,
  ): Promise<GoogleIdTokenClaims> {
    const parts = idToken.split('.');
    if (parts.length !== 3) {
      throw new UnauthorizedException('oauth_failed');
    }

    const [headerB64, payloadB64, signatureB64] = parts;
    let header: GoogleIdTokenHeader;
    let claims: GoogleIdTokenClaims;
    try {
      header = this.decodeBase64UrlJson<GoogleIdTokenHeader>(headerB64);
      claims = this.decodeBase64UrlJson<GoogleIdTokenClaims>(payloadB64);
    } catch {
      throw new UnauthorizedException('oauth_failed');
    }

    if (header.alg !== 'RS256' || !header.kid) {
      throw new UnauthorizedException('oauth_failed');
    }

    const jwk = await this.getGoogleJwk(header.kid, timeoutMs);
    if (!jwk) {
      throw new UnauthorizedException('oauth_failed');
    }

    let signatureValid = false;
    try {
      const publicKey = crypto.createPublicKey({ key: jwk, format: 'jwk' });
      signatureValid = crypto.verify(
        'RSA-SHA256',
        Buffer.from(`${headerB64}.${payloadB64}`, 'utf8'),
        publicKey,
        Buffer.from(signatureB64, 'base64url'),
      );
    } catch {
      signatureValid = false;
    }

    if (!signatureValid) {
      throw new UnauthorizedException('oauth_failed');
    }

    if (!claims.iss || !GOOGLE_ISSUERS.has(claims.iss)) {
      throw new UnauthorizedException('oauth_failed');
    }

    const audienceMatch = Array.isArray(claims.aud)
      ? claims.aud.includes(clientId) && claims.azp === clientId
      : claims.aud === clientId;
    if (!audienceMatch) {
      throw new UnauthorizedException('oauth_failed');
    }

    const nowSec = Math.floor(Date.now() / 1000);
    if (typeof claims.exp !== 'number' || nowSec >= claims.exp + 30) {
      throw new UnauthorizedException('oauth_failed');
    }
    if (typeof claims.iat === 'number' && claims.iat > nowSec + 60) {
      throw new UnauthorizedException('oauth_failed');
    }

    if (!this.constantTimeEqualStrings(claims.nonce, expectedNonce)) {
      throw new UnauthorizedException('oauth_failed');
    }

    if (!claims.sub || !claims.email || claims.email_verified !== true) {
      throw new UnauthorizedException('unverified_email');
    }

    return claims;
  }

  async exchangeCodeAndAuthenticate(
    params: ExchangeOAuthParams,
    clientIp: string,
    userAgent: string,
  ) {
    const { clientId, clientSecret, callbackUrl, timeoutMs } = this.getOAuthConfig();
    if (!clientId || !clientSecret) {
      throw new ServiceUnavailableException(
        'Google OAuth is not configured on the server.',
      );
    }

    const tokenRes = await this.fetchWithTimeout(
      'https://oauth2.googleapis.com/token',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code: params.code,
          client_id: clientId,
          client_secret: clientSecret,
          redirect_uri: callbackUrl,
          grant_type: 'authorization_code',
          code_verifier: params.codeVerifier,
        }),
      },
      timeoutMs,
    );

    if (!tokenRes.ok) {
      const errText = await tokenRes.text().catch(() => '');
      this.logger.warn(`Google token exchange failed (${tokenRes.status}): ${errText}`);
      throw new UnauthorizedException('oauth_failed');
    }

    const tokenJson = (await tokenRes.json().catch(() => ({}))) as GoogleTokenResponse;
    if (!tokenJson.access_token || !tokenJson.id_token) {
      throw new UnauthorizedException('oauth_failed');
    }

    const idClaims = await this.verifyIdToken(
      tokenJson.id_token,
      clientId,
      params.expectedNonce,
      timeoutMs,
    );

    const profileRes = await this.fetchWithTimeout(
      'https://www.googleapis.com/oauth2/v3/userinfo',
      {
        method: 'GET',
        headers: { Authorization: `Bearer ${tokenJson.access_token}` },
      },
      timeoutMs,
    );

    if (!profileRes.ok) {
      throw new UnauthorizedException('oauth_failed');
    }

    const profile = (await profileRes.json().catch(() => ({}))) as GoogleUserInfo;
    if (!profile.email || profile.email_verified !== true) {
      throw new UnauthorizedException('unverified_email');
    }

    if (
      (profile.sub && profile.sub !== idClaims.sub) ||
      profile.email.toLowerCase() !== idClaims.email!.toLowerCase()
    ) {
      throw new UnauthorizedException('oauth_failed');
    }

    return this.authService.loginWithGoogleEmail(idClaims.email!, clientIp, userAgent);
  }
}
