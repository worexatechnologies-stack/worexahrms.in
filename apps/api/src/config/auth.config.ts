export interface AuthConfig {
  accessSecret: string;
  accessExpiresIn: string;
  refreshExpiresIn: string;
  cookieSameSite: 'lax' | 'strict' | 'none';
  cookieSecure: boolean;
}

export function getAuthConfig(): AuthConfig {
  const rawSameSite = (process.env.COOKIE_SAMESITE || 'Lax').toLowerCase();
  const cookieSameSite =
    rawSameSite === 'strict' || rawSameSite === 'none' ? rawSameSite : 'lax';
  return {
    // Access tokens are signed JWTs; refresh tokens use opaque CSPRNG bytes
    // hashed with SHA-256 in the refresh_tokens table (no JWT refresh secret).
    accessSecret: process.env.JWT_ACCESS_SECRET || '',
    accessExpiresIn: process.env.JWT_ACCESS_EXPIRES_IN || '15m',
    refreshExpiresIn: process.env.JWT_REFRESH_EXPIRES_IN || '30d',
    cookieSameSite,
    cookieSecure: process.env.COOKIE_SECURE === 'true',
  };
}
