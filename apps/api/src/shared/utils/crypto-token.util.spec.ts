import { InternalServerErrorException } from '@nestjs/common';
import {
  assertProductionSecrets,
  hmacSha256Hex,
  resolveServerHmacSecret,
} from './crypto-token.util';

describe('crypto-token.util', () => {
  const savedEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...savedEnv };
  });

  const setValidProdEnv = () => {
    process.env.NODE_ENV = 'production';
    process.env.JWT_ACCESS_SECRET = '9f8e7d6c5b4a39281726354453627180abcdef123456';
    process.env.DATABASE_URL = 'postgresql://postgres:strongpass@db.internal:5432/worexa_hrms';
    process.env.CORS_ORIGIN = 'https://app.worexatechnologies.com';
    process.env.REDIS_URL = 'redis://redis.internal:6379';
    delete process.env.POSTGRES_HOST;
    delete process.env.POSTGRES_DB;
    delete process.env.POSTGRES_ADMIN_USER;
    delete process.env.ALLOWED_ORIGINS;
    delete process.env.REDIS_DISABLED;
  };

  it('throws in production when HMAC secret keys are missing', () => {
    const fakeConfig: any = {
      get: (k: string) => (k === 'NODE_ENV' ? 'production' : undefined),
    };
    delete process.env.OTP_HMAC_SECRET;
    delete process.env.JWT_ACCESS_SECRET;

    expect(() =>
      resolveServerHmacSecret(fakeConfig, ['OTP_HMAC_SECRET', 'JWT_ACCESS_SECRET']),
    ).toThrow(InternalServerErrorException);
  });

  it('uses an ephemeral CSPRNG secret (not any static literal) when unset in test/dev', () => {
    const fakeConfig: any = {
      get: (k: string) => (k === 'NODE_ENV' ? 'test' : undefined),
    };
    delete process.env.JWT_ACCESS_SECRET;
    const resolved = resolveServerHmacSecret(fakeConfig, ['JWT_ACCESS_SECRET']);
    expect(resolved).toMatch(/^[a-f0-9]{64}$/);
    expect(resolved).not.toBe('worexa-otp-dev-secret');
  });

  it('produces keyed domain-separated HMAC-SHA256 digests', () => {
    const h1 = hmacSha256Hex('secret-a', 'password-reset', 'token123');
    const h2 = hmacSha256Hex('secret-a', 'onboarding-token', 'token123');
    const h3 = hmacSha256Hex('secret-b', 'onboarding-token', 'token123');
    expect(h1).toMatch(/^[a-f0-9]{64}$/);
    expect(h1).not.toBe(h2);
    expect(h2).not.toBe(h3);
  });

  it('rejects short or placeholder secrets and missing DATABASE_URL / CORS_ORIGIN / REDIS_URL in production', () => {
    setValidProdEnv();
    expect(() => assertProductionSecrets()).not.toThrow();

    process.env.JWT_ACCESS_SECRET = 'short-secret';
    expect(() => assertProductionSecrets()).toThrow(/JWT_ACCESS_SECRET/);

    setValidProdEnv();
    process.env.JWT_ACCESS_SECRET = 'REPLACE_WITH_64_CHAR_RANDOM_HEX_SECRET';
    expect(() => assertProductionSecrets()).toThrow(/JWT_ACCESS_SECRET/);

    setValidProdEnv();
    delete process.env.DATABASE_URL;
    expect(() => assertProductionSecrets()).toThrow(/DATABASE_URL/);

    setValidProdEnv();
    delete process.env.CORS_ORIGIN;
    expect(() => assertProductionSecrets()).toThrow(/CORS_ORIGIN/);

    setValidProdEnv();
    process.env.CORS_ORIGIN = '*';
    expect(() => assertProductionSecrets()).toThrow(/CORS_ORIGIN/);

    setValidProdEnv();
    delete process.env.REDIS_URL;
    expect(() => assertProductionSecrets()).toThrow(/REDIS_URL/);

    process.env.REDIS_DISABLED = 'true';
    expect(() => assertProductionSecrets()).not.toThrow();
  });
});
