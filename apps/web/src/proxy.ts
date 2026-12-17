import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import {
  buildSecurityHeaders,
  generateCspNonce,
} from '@/lib/security/security-headers';

export function proxy(request: NextRequest) {
  const nonce = generateCspNonce();
  const isDev = process.env.NODE_ENV !== 'production';
  const trustUpstreamProxy = process.env.TRUST_UPSTREAM_PROXY === 'true';
  const forwardedProto = trustUpstreamProxy
    ? request.headers.get('x-forwarded-proto')?.split(',').pop()?.trim().toLowerCase()
    : undefined;
  const isHttps = request.nextUrl.protocol === 'https:' || forwardedProto === 'https';

  const securityHeaders = buildSecurityHeaders({
    nonce,
    isDev,
    isHttps,
    apiUrl: process.env.NEXT_PUBLIC_API_URL,
  });

  // Forward nonce & CSP on incoming request headers so Next.js SSR attaches
  // matching `nonce="..."` attributes to framework and hydration `<script>` tags.
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-nonce', nonce);
  requestHeaders.set('Content-Security-Policy', securityHeaders['Content-Security-Policy']);

  const response = NextResponse.next({
    request: {
      headers: requestHeaders,
    },
  });

  for (const [name, value] of Object.entries(securityHeaders)) {
    response.headers.set(name, value);
  }

  return response;
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|api/v1).*)'],
};
