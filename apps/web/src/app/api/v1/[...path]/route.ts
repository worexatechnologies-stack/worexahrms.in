import http from 'node:http';
import https from 'node:https';
import { NextRequest, NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const HOP_BY_HOP_REQUEST_HEADERS = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailers',
  'transfer-encoding',
  'upgrade',
  'proxy-connection',
  'host',
  'content-length',
  'accept-encoding',
]);

const SPOOFABLE_PROXY_HEADERS = new Set([
  'x-forwarded-for',
  'x-forwarded-host',
  'x-forwarded-proto',
  'x-forwarded-port',
  'x-real-ip',
  'cf-connecting-ip',
  'true-client-ip',
  'forwarded',
  'x-original-url',
  'x-rewrite-url',
]);

const MAX_JSON_BODY_BYTES = 1 * 1024 * 1024; // 1 MiB
const MAX_MULTIPART_BODY_BYTES = 12 * 1024 * 1024; // 12 MiB (supports up to 10x2MB onboarding or 5MB avatar)

const HOP_BY_HOP_RESPONSE_HEADERS = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailers',
  'transfer-encoding',
  'upgrade',
  'content-length',
]);

const RETRYABLE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const TRANSIENT_SOCKET_CODES = new Set([
  'ECONNRESET',
  'ECONNREFUSED',
  'EPIPE',
  'ETIMEDOUT',
  'EHOSTUNREACH',
]);
const NULL_BODY_STATUSES = new Set([101, 204, 205, 304]);

const SHARED_HTTP_AGENT = new http.Agent({
  keepAlive: true,
  keepAliveMsecs: 1000,
  maxSockets: 256,
  maxFreeSockets: 64,
  timeout: 30_000,
});

const SHARED_HTTPS_AGENT = new https.Agent({
  keepAlive: true,
  keepAliveMsecs: 1000,
  maxSockets: 256,
  maxFreeSockets: 64,
  timeout: 30_000,
});

interface UpstreamResponse {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: Buffer;
}

function getApiBaseUrl(): string {
  return (process.env.API_INTERNAL_URL || 'http://127.0.0.1:4000').replace(/\/+$/, '');
}

function isTransientSocketError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = (err as NodeJS.ErrnoException).code;
  const message = String((err as Error).message || '');
  return Boolean(
    (code && TRANSIENT_SOCKET_CODES.has(code)) ||
      message.includes('socket hang up') ||
      message.includes('ECONNRESET'),
  );
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function forwardHttpRequest(
  targetUrl: URL,
  method: string,
  headers: Record<string, string>,
  body: Buffer | null,
  signal: AbortSignal,
): Promise<UpstreamResponse> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      const abortErr = new Error('Client aborted request');
      abortErr.name = 'AbortError';
      reject(abortErr);
      return;
    }

    const transport = targetUrl.protocol === 'https:' ? https : http;
    const agent = targetUrl.protocol === 'https:' ? SHARED_HTTPS_AGENT : SHARED_HTTP_AGENT;
    let settled = false;

    const finishResolve = (res: UpstreamResponse) => {
      if (settled) return;
      settled = true;
      signal.removeEventListener('abort', onAbort);
      resolve(res);
    };

    const finishReject = (err: unknown) => {
      if (settled) return;
      settled = true;
      signal.removeEventListener('abort', onAbort);
      reject(err);
    };

    const req = transport.request(
      targetUrl,
      {
        method,
        headers,
        agent,
        timeout: 30_000,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer | string) => {
          chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
        });
        res.on('end', () => {
          finishResolve({
            status: res.statusCode ?? 502,
            headers: res.headers,
            body: Buffer.concat(chunks),
          });
        });
        res.on('error', finishReject);
        res.on('aborted', () => {
          const err = new Error('Upstream response aborted') as NodeJS.ErrnoException;
          err.code = 'ECONNRESET';
          finishReject(err);
        });
      },
    );

    const onAbort = () => {
      req.destroy();
      const abortErr = new Error('Client aborted request');
      abortErr.name = 'AbortError';
      finishReject(abortErr);
    };

    signal.addEventListener('abort', onAbort, { once: true });

    req.on('timeout', () => {
      const err = new Error('Upstream request timed out') as NodeJS.ErrnoException;
      err.code = 'ETIMEDOUT';
      req.destroy(err);
    });

    req.on('error', finishReject);

    if (body && body.length > 0) {
      req.end(body);
    } else {
      req.end();
    }
  });
}

function buildForwardHeaders(req: NextRequest): Record<string, string> {
  const out: Record<string, string> = {};
  const trustUpstreamProxy = process.env.TRUST_UPSTREAM_PROXY === 'true';
  const trustCloudflare = process.env.TRUST_CLOUDFLARE === 'true';
  const trustXRealIp = process.env.TRUST_X_REAL_IP !== 'false';

  req.headers.forEach((value, key) => {
    const lower = key.toLowerCase();
    if (HOP_BY_HOP_REQUEST_HEADERS.has(lower)) return;
    if (SPOOFABLE_PROXY_HEADERS.has(lower)) {
      // Only forward explicitly trusted upstream proxy IP headers when behind a configured reverse proxy.
      if (trustUpstreamProxy) {
        if (lower === 'x-forwarded-for') {
          out[lower] = value;
        } else if (lower === 'x-real-ip' && trustXRealIp && !value.includes(',')) {
          out[lower] = value.trim();
        } else if (lower === 'cf-connecting-ip' && trustCloudflare && !value.includes(',')) {
          out[lower] = value.trim();
        }
      }
      return;
    }
    out[lower] = value;
  });

  const incomingHost = req.headers.get('host');
  if (incomingHost) {
    out['x-forwarded-host'] = incomingHost;
  }

  const proto = req.nextUrl.protocol.replace(/:$/, '');
  if (proto) {
    out['x-forwarded-proto'] = proto;
  }

  return out;
}

function isSafeUpstreamPath(pathname: string): boolean {
  if (!pathname.startsWith('/api/v1/') || pathname.startsWith('//')) return false;
  let decoded = pathname;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return false;
  }
  for (const candidate of [pathname, decoded]) {
    if (candidate.includes('..') || candidate.includes('\\') || candidate.includes('@')) return false;
    if (/[\x00-\x1f\x7f]/.test(candidate)) return false;
  }
  return true;
}

async function readBoundedBody(
  req: NextRequest,
  maxBytes: number,
): Promise<{ body: Buffer | null; tooLarge: boolean }> {
  const contentLengthHeader = req.headers.get('content-length');
  if (contentLengthHeader) {
    const declared = Number(contentLengthHeader);
    if (Number.isFinite(declared) && declared > maxBytes) {
      return { body: null, tooLarge: true };
    }
  }
  if (!req.body) return { body: null, tooLarge: false };

  const reader = req.body.getReader();
  const chunks: Buffer[] = [];
  let totalBytes = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value || value.byteLength === 0) continue;
    totalBytes += value.byteLength;
    if (totalBytes > maxBytes) {
      await reader.cancel().catch(() => undefined);
      return { body: null, tooLarge: true };
    }
    chunks.push(Buffer.from(value));
  }

  return { body: chunks.length > 0 ? Buffer.concat(chunks) : null, tooLarge: false };
}

function buildResponseHeaders(upstreamHeaders: http.IncomingHttpHeaders): Headers {
  const headers = new Headers();

  for (const [key, value] of Object.entries(upstreamHeaders)) {
    if (value === undefined) continue;
    const lower = key.toLowerCase();
    if (HOP_BY_HOP_RESPONSE_HEADERS.has(lower)) continue;

    if (lower === 'set-cookie') {
      const cookies = Array.isArray(value) ? value : [value];
      for (const cookie of cookies) {
        headers.append('set-cookie', cookie);
      }
      continue;
    }

    if (Array.isArray(value)) {
      headers.set(lower, value.join(', '));
    } else {
      headers.set(lower, value);
    }
  }

  return headers;
}

const UPSTREAM_LOG_WINDOW_MS = 10_000;
let lastUpstreamErrorMsg = '';
let lastUpstreamErrorLogAt = 0;
let suppressedUpstreamErrors = 0;

function logUpstreamErrorThrottled(errMsg: string): void {
  const now = Date.now();
  if (errMsg === lastUpstreamErrorMsg && now - lastUpstreamErrorLogAt < UPSTREAM_LOG_WINDOW_MS) {
    suppressedUpstreamErrors += 1;
    return;
  }
  const suffix =
    suppressedUpstreamErrors > 0 ? ` (${suppressedUpstreamErrors} repeated errors suppressed)` : '';
  lastUpstreamErrorMsg = errMsg;
  lastUpstreamErrorLogAt = now;
  suppressedUpstreamErrors = 0;
  console.error(`[API Proxy] Upstream error: ${errMsg}${suffix}`);
}

async function handleProxy(
  req: NextRequest,
  context: { params: Promise<{ path?: string[] }> },
): Promise<NextResponse> {
  const { path = [] } = await context.params;
  const apiBase = getApiBaseUrl();
  const upstreamPath = req.nextUrl.pathname.startsWith('/api/v1')
    ? req.nextUrl.pathname
    : `/api/v1/${path.map((segment) => encodeURIComponent(segment)).join('/')}`;

  if (!isSafeUpstreamPath(upstreamPath)) {
    return NextResponse.json(
      { success: false, message: 'Invalid API request path.', errors: {}, data: null },
      { status: 400 },
    );
  }

  const expectedOrigin = new URL(apiBase).origin;
  const targetUrl = new URL(`${upstreamPath}${req.nextUrl.search}`, apiBase);
  if (targetUrl.origin !== expectedOrigin) {
    return NextResponse.json(
      { success: false, message: 'Invalid API request destination.', errors: {}, data: null },
      { status: 400 },
    );
  }

  const method = req.method.toUpperCase();
  const forwardHeaders = buildForwardHeaders(req);

  let requestBody: Buffer | null = null;
  if (method !== 'GET' && method !== 'HEAD') {
    const contentType = String(req.headers.get('content-type') || '').toLowerCase();
    const maxBytes = contentType.includes('multipart/form-data')
      ? MAX_MULTIPART_BODY_BYTES
      : MAX_JSON_BODY_BYTES;
    const { body, tooLarge } = await readBoundedBody(req, maxBytes);
    if (tooLarge) {
      return NextResponse.json(
        { success: false, message: 'Request payload exceeds maximum allowed size.', errors: {}, data: null },
        { status: 413 },
      );
    }
    if (body && body.length > 0) {
      requestBody = body;
      forwardHeaders['content-length'] = String(requestBody.byteLength);
    }
  }

  const maxAttempts = RETRYABLE_METHODS.has(method) ? 2 : 1;
  let lastError: unknown = null;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      const upstream = await forwardHttpRequest(
        targetUrl,
        method,
        forwardHeaders,
        requestBody,
        req.signal,
      );

      const resHeaders = buildResponseHeaders(upstream.headers);
      const omitBody = method === 'HEAD' || NULL_BODY_STATUSES.has(upstream.status);

      return new NextResponse(omitBody ? null : new Uint8Array(upstream.body), {
        status: upstream.status,
        headers: resHeaders,
      });
    } catch (err) {
      if ((err as Error)?.name === 'AbortError' || req.signal.aborted) {
        return new NextResponse(null, { status: 499 });
      }
      lastError = err;
      if (attempt < maxAttempts - 1 && isTransientSocketError(err)) {
        await sleep(100 * (attempt + 1));
        continue;
      }
      break;
    }
  }

  const errMsg =
    lastError instanceof Error ? lastError.message : 'Backend API temporarily unavailable';
  logUpstreamErrorThrottled(errMsg);

  return NextResponse.json(
    {
      success: false,
      message: 'API service temporarily unavailable. Please try again shortly.',
      errors: {},
      data: null,
    },
    { status: 503, headers: { 'Retry-After': '10' } },
  );
}

export {
  handleProxy as GET,
  handleProxy as POST,
  handleProxy as PUT,
  handleProxy as PATCH,
  handleProxy as DELETE,
  handleProxy as OPTIONS,
  handleProxy as HEAD,
};
