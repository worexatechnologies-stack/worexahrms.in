import * as net from 'net';

function stripIpv4MappedPrefix(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.toLowerCase().startsWith('::ffff:')) {
    const v4 = trimmed.slice(7);
    if (net.isIPv4(v4)) return v4;
  }
  return trimmed;
}

function isTrustedProxyPeer(rawPeer?: string): boolean {
  if (!rawPeer) return false;
  const peer = stripIpv4MappedPrefix(rawPeer);
  if (peer === '127.0.0.1' || peer === '::1') return true;
  if (net.isIPv4(peer)) {
    const parts = peer.split('.').map(Number);
    // RFC1918 & loopback (127.0.0.0/8, 10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16)
    if (parts[0] === 127 || parts[0] === 10) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
  }
  if (net.isIPv6(peer)) {
    const lower = peer.toLowerCase();
    if (lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80:')) {
      return true;
    }
  }
  return false;
}

function normalizeValidatedIp(
  candidate?: string | string[],
  rejectMultiValue = false,
): string | null {
  if (!candidate) return null;
  if (Array.isArray(candidate)) {
    if (rejectMultiValue && candidate.length > 1) return null;
    candidate = candidate[candidate.length - 1];
  }
  if (rejectMultiValue && candidate.includes(',')) {
    return null;
  }
  const parts = candidate
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  const selected = parts.length > 0 ? parts[parts.length - 1] : '';
  if (!selected) return null;
  const unwrapped = stripIpv4MappedPrefix(selected);
  const ipType = net.isIP(unwrapped);
  if (ipType === 4) return unwrapped;
  if (ipType === 6) {
    // Normalize IPv6 clients to their /64 prefix so attackers cannot bypass limits by rotating host bits.
    if (unwrapped === '::1') return '::1';
    const expanded = unwrapped.toLowerCase().split('::');
    const left = expanded[0] ? expanded[0].split(':').filter(Boolean) : [];
    const right = expanded[1] ? expanded[1].split(':').filter(Boolean) : [];
    const missing = Math.max(0, 8 - (left.length + right.length));
    const full = [...left, ...Array(missing).fill('0'), ...right];
    if (full.length === 8) {
      return `${full.slice(0, 4).map((g) => g.padStart(4, '0')).join(':')}::/64`;
    }
    return unwrapped.toLowerCase();
  }
  return null;
}

/**
 * Resolves the client IP safely using Express's trust-proxy-verified `req.ip` /
 * socket remoteAddress. Client-supplied proxy headers (`CF-Connecting-IP`, `X-Real-IP`)
 * are ignored unless explicitly opted in AND the direct TCP peer is a trusted private/loopback proxy.
 */
export function extractClientIp(req: {
  headers?: Record<string, string | string[] | undefined>;
  ip?: string;
  socket?: { remoteAddress?: string };
  connection?: { remoteAddress?: string };
}): string {
  const headers = req?.headers || {};
  const peerRaw = req?.socket?.remoteAddress ?? req?.connection?.remoteAddress;
  const peerTrusted = isTrustedProxyPeer(peerRaw);

  if (peerTrusted && process.env.TRUST_CLOUDFLARE === 'true') {
    const cf = normalizeValidatedIp(headers['cf-connecting-ip'], true);
    if (cf) return cf;
  }

  if (peerTrusted && process.env.TRUST_X_REAL_IP === 'true') {
    const real = normalizeValidatedIp(headers['x-real-ip'], true);
    if (real) return real;
  }

  return (
    normalizeValidatedIp(req?.ip) ??
    normalizeValidatedIp(peerRaw) ??
    '127.0.0.1'
  );
}
