import type { NextConfig } from 'next';
import { buildSecurityHeaders } from './src/lib/security/security-headers';

const isDev = process.env.NODE_ENV !== 'production';

function toHeaderEntries(record: Record<string, string>) {
  return Object.entries(record).map(([key, value]) => ({ key, value }));
}

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  compress: true,
  images: {
    unoptimized: true,
  },
  experimental: {
    optimizePackageImports: ['lucide-react', '@tanstack/react-query'],
  },
  transpilePackages: [
    '@hrms/shared',
    '@hrms/shared-types',
    '@hrms/api-contracts',
    '@hrms/validation',
    '@hrms/shared-utils',
  ],
  async headers() {
    const baseStaticHeaders = buildSecurityHeaders({
      isDev,
      isHttps: !isDev,
      isStaticAsset: true,
    });
    const apiHeaders = buildSecurityHeaders({
      isDev,
      isHttps: !isDev,
      isApiRoute: true,
    });

    return [
      {
        source: '/:path*',
        headers: toHeaderEntries(baseStaticHeaders),
      },
      {
        source: '/fonts/:path*',
        headers: [
          ...toHeaderEntries(baseStaticHeaders),
          { key: 'Cache-Control', value: 'public, max-age=31536000, immutable' },
        ],
      },
      {
        source: '/api/v1/:path*',
        headers: toHeaderEntries(apiHeaders),
      },
    ];
  },
};

export default nextConfig;
