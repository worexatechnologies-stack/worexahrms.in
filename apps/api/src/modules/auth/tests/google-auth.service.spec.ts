import { ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import * as crypto from 'crypto';
import { GoogleAuthService } from '../application/services/google-auth.service';

describe('GoogleAuthService', () => {
  const originalFetch = global.fetch;

  const clientId = '371624947111-test.apps.googleusercontent.com';
  const baseEnv: Record<string, string> = {
    GOOGLE_CLIENT_ID: clientId,
    GOOGLE_CLIENT_SECRET: 'test-secret',
    GOOGLE_CALLBACK_URL: 'http://localhost:4000/api/v1/auth/google/callback',
    WEB_URL: 'http://localhost:3000',
    JWT_ACCESS_SECRET: 'test-jwt-secret-key-at-least-32-chars!!',
  };

  function makeSignedIdToken(
    claims: Record<string, unknown>,
    kid = 'test-kid-1',
  ): { idToken: string; jwk: Record<string, unknown> } {
    const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
      modulusLength: 2048,
    });
    const publicJwk = {
      ...(publicKey.export({ format: 'jwk' }) as Record<string, unknown>),
      kid,
      alg: 'RS256',
      use: 'sig',
    };
    const headerB64 = Buffer.from(
      JSON.stringify({ alg: 'RS256', kid, typ: 'JWT' }),
      'utf8',
    ).toString('base64url');
    const payloadB64 = Buffer.from(JSON.stringify(claims), 'utf8').toString('base64url');
    const signingInput = `${headerB64}.${payloadB64}`;
    const signature = crypto
      .sign('RSA-SHA256', Buffer.from(signingInput, 'utf8'), privateKey)
      .toString('base64url');
    return {
      idToken: `${signingInput}.${signature}`,
      jwk: publicJwk,
    };
  }

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it('throws ServiceUnavailableException when Google client credentials are missing', () => {
    const config = { get: jest.fn().mockReturnValue('') } as any;
    const authService = { loginWithGoogleEmail: jest.fn() } as any;
    const service = new GoogleAuthService(config, authService);

    expect(() => service.createAuthorizationRequest()).toThrow(
      ServiceUnavailableException,
    );
  });

  it('builds PKCE S256 + OIDC nonce authorization URL and verifies HMAC context cookie', () => {
    const config = { get: jest.fn((k: string) => baseEnv[k]) } as any;
    const authService = { loginWithGoogleEmail: jest.fn() } as any;
    const service = new GoogleAuthService(config, authService);

    const { authorizationUrl, signedContextCookie } = service.createAuthorizationRequest();
    const url = new URL(authorizationUrl);

    expect(url.origin + url.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(url.searchParams.get('client_id')).toBe(clientId);
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('code_challenge')).toBeTruthy();
    expect(url.searchParams.get('nonce')).toBeTruthy();

    const state = url.searchParams.get('state')!;
    const nonce = url.searchParams.get('nonce')!;
    const ctx = service.verifyContextCookie(signedContextCookie, state);
    expect(ctx).not.toBeNull();
    expect(ctx!.nonce).toBe(nonce);

    const expectedChallenge = crypto
      .createHash('sha256')
      .update(ctx!.codeVerifier)
      .digest('base64url');
    expect(url.searchParams.get('code_challenge')).toBe(expectedChallenge);

    // Tampered cookie or wrong state fails verification
    expect(service.verifyContextCookie(`${signedContextCookie}x`, state)).toBeNull();
    expect(service.verifyContextCookie(signedContextCookie, 'wrong-state')).toBeNull();
  });

  it('exchanges code with PKCE code_verifier, verifies RS256 id_token + nonce + userinfo, and delegates login', async () => {
    const config = { get: jest.fn((k: string) => baseEnv[k]) } as any;
    const authService = {
      loginWithGoogleEmail: jest.fn().mockResolvedValue({
        accessToken: 'jwt-access',
        refreshToken: 'jwt-refresh',
        role: 'employee',
        email: 'aarav@worexa.com',
      }),
    } as any;

    const expectedNonce = 'nonce-test-value-1234567890';
    const { idToken, jwk } = makeSignedIdToken({
      iss: 'https://accounts.google.com',
      aud: clientId,
      sub: 'google-sub-1',
      email: 'aarav@worexa.com',
      email_verified: true,
      nonce: expectedNonce,
      iat: Math.floor(Date.now() / 1000),
      exp: Math.floor(Date.now() / 1000) + 300,
    });

    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ access_token: 'google-access-token', id_token: idToken }),
      } as any)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ keys: [jwk] }),
      } as any)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          sub: 'google-sub-1',
          email: 'aarav@worexa.com',
          email_verified: true,
        }),
      } as any);
    global.fetch = fetchMock;

    const service = new GoogleAuthService(config, authService);
    const res = await service.exchangeCodeAndAuthenticate(
      {
        code: 'auth-code',
        codeVerifier: 'pkce-verifier-value-at-least-32-chars-long',
        expectedNonce,
      },
      '127.0.0.1',
      'Jest',
    );

    expect(fetchMock).toHaveBeenCalledTimes(3);
    const tokenInit = fetchMock.mock.calls[0][1] as RequestInit;
    expect(tokenInit.signal).toBeInstanceOf(AbortSignal);
    expect((tokenInit.body as URLSearchParams).get('code_verifier')).toBe(
      'pkce-verifier-value-at-least-32-chars-long',
    );
    expect(authService.loginWithGoogleEmail).toHaveBeenCalledWith(
      'aarav@worexa.com',
      '127.0.0.1',
      'Jest',
    );
    expect(res.accessToken).toBe('jwt-access');
  });

  it('rejects id_token when OIDC nonce does not match', async () => {
    const config = { get: jest.fn((k: string) => baseEnv[k]) } as any;
    const authService = { loginWithGoogleEmail: jest.fn() } as any;

    const { idToken, jwk } = makeSignedIdToken({
      iss: 'https://accounts.google.com',
      aud: clientId,
      sub: 'google-sub-1',
      email: 'aarav@worexa.com',
      email_verified: true,
      nonce: 'attacker-injected-nonce',
      exp: Math.floor(Date.now() / 1000) + 300,
    });

    global.fetch = jest
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ access_token: 'google-access-token', id_token: idToken }),
      } as any)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ keys: [jwk] }),
      } as any);

    const service = new GoogleAuthService(config, authService);
    await expect(
      service.exchangeCodeAndAuthenticate(
        {
          code: 'auth-code',
          codeVerifier: 'pkce-verifier-value-at-least-32-chars-long',
          expectedNonce: 'expected-session-nonce-1234',
        },
        '127.0.0.1',
        'Jest',
      ),
    ).rejects.toThrow(UnauthorizedException);
    expect(authService.loginWithGoogleEmail).not.toHaveBeenCalled();
  });

  it('rejects unverified Google email profiles', async () => {
    const config = { get: jest.fn((k: string) => baseEnv[k]) } as any;
    const authService = { loginWithGoogleEmail: jest.fn() } as any;

    const expectedNonce = 'nonce-test-value-1234567890';
    const { idToken, jwk } = makeSignedIdToken({
      iss: 'https://accounts.google.com',
      aud: clientId,
      sub: 'google-sub-1',
      email: 'aarav@worexa.com',
      email_verified: false,
      nonce: expectedNonce,
      exp: Math.floor(Date.now() / 1000) + 300,
    });

    global.fetch = jest
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ access_token: 'google-access-token', id_token: idToken }),
      } as any)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ keys: [jwk] }),
      } as any);

    const service = new GoogleAuthService(config, authService);
    await expect(
      service.exchangeCodeAndAuthenticate(
        {
          code: 'auth-code',
          codeVerifier: 'pkce-verifier-value-at-least-32-chars-long',
          expectedNonce,
        },
        '127.0.0.1',
        'Jest',
      ),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('aborts hung upstream Google requests and fails closed with ServiceUnavailableException', async () => {
    const config = { get: jest.fn((k: string) => baseEnv[k]) } as any;
    const authService = { loginWithGoogleEmail: jest.fn() } as any;

    const abortErr = new Error('The operation was aborted');
    abortErr.name = 'AbortError';
    global.fetch = jest.fn().mockRejectedValueOnce(abortErr);

    const service = new GoogleAuthService(config, authService);
    await expect(
      service.exchangeCodeAndAuthenticate(
        {
          code: 'auth-code',
          codeVerifier: 'pkce-verifier-value-at-least-32-chars-long',
          expectedNonce: 'nonce-1234567890123456',
        },
        '127.0.0.1',
        'Jest',
      ),
    ).rejects.toThrow(ServiceUnavailableException);
  });
});
