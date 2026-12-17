import { getAppConfig } from './app.config';
import { getSecurityConfig, isCorsOriginAllowed } from './security.config';

describe('SecurityConfig & AppConfig hardening', () => {
  const originalCors = process.env.CORS_ORIGIN;
  const originalEnv = process.env.NODE_ENV;
  const originalSwagger = process.env.ENABLE_SWAGGER;
  const originalTrustProxy = process.env.TRUST_PROXY;

  afterEach(() => {
    process.env.CORS_ORIGIN = originalCors;
    process.env.NODE_ENV = originalEnv;
    process.env.ENABLE_SWAGGER = originalSwagger;
    process.env.TRUST_PROXY = originalTrustProxy;
  });

  it('strips wildcard (*) origins from allowedOrigins and normalizes trailing slashes', () => {
    process.env.CORS_ORIGIN = '*, https://app.worexa.com/, http://localhost:3000';
    const sec = getSecurityConfig();

    expect(sec.allowedOrigins).toEqual(['https://app.worexa.com', 'http://localhost:3000']);
    expect(isCorsOriginAllowed('https://app.worexa.com/', sec.allowedOrigins)).toBe(true);
    expect(isCorsOriginAllowed('https://evil.example', sec.allowedOrigins)).toBe(false);
    expect(isCorsOriginAllowed('*', sec.allowedOrigins)).toBe(false);
  });

  it('disables Swagger automatically in production and staging unless explicitly enabled', () => {
    delete process.env.ENABLE_SWAGGER;
    process.env.NODE_ENV = 'production';
    expect(getAppConfig().swaggerEnabled).toBe(false);

    process.env.NODE_ENV = 'staging';
    expect(getAppConfig().swaggerEnabled).toBe(false);

    process.env.NODE_ENV = 'development';
    expect(getAppConfig().swaggerEnabled).toBe(true);

    process.env.NODE_ENV = 'production';
    process.env.ENABLE_SWAGGER = 'true';
    expect(getAppConfig().swaggerEnabled).toBe(true);
  });

  it('defaults trustProxy to loopback to prevent unverified forwarded-header spoofing', () => {
    delete process.env.TRUST_PROXY;
    expect(getSecurityConfig().trustProxy).toBe('loopback');

    process.env.TRUST_PROXY = '1';
    expect(getSecurityConfig().trustProxy).toBe(1);
  });
});
