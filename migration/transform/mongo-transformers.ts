export function normalizeMongoId(raw: unknown): string {
  if (!raw) return '';
  if (typeof raw === 'string') return raw.trim();
  if (typeof raw === 'object' && raw !== null && 'toHexString' in raw && typeof (raw as { toHexString: () => string }).toHexString === 'function') {
    return (raw as { toHexString: () => string }).toHexString();
  }
  return String(raw).trim();
}

export function normalizeDecimalString(raw: unknown, fallback = '0.00'): string {
  const num = Number(raw ?? 0);
  return Number.isFinite(num) ? num.toFixed(2) : fallback;
}
