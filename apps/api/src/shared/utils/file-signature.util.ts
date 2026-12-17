const MIME_ALIASES: Record<string, string> = {
  'image/jpg': 'image/jpeg',
};

/**
 * Normalizes MIME aliases (e.g. image/jpg -> image/jpeg).
 */
export function normalizeMime(mime?: string | null): string {
  const lower = String(mime || '').trim().toLowerCase();
  return MIME_ALIASES[lower] || lower;
}

/**
 * Inspects binary magic bytes to identify real file formats and returns the
 * canonical MIME type only if it belongs to `allowedMimes`.
 */
export function detectVerifiedMime(
  buffer: Buffer | undefined | null,
  allowedMimes: ReadonlySet<string>,
): string | null {
  if (!buffer || buffer.length < 4) return null;

  let detected: string | null = null;

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    detected = 'image/png';
  }
  // JPEG: FF D8 FF
  else if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    detected = 'image/jpeg';
  }
  // GIF: GIF87a / GIF89a
  else if (
    buffer.length >= 6 &&
    (buffer.subarray(0, 6).toString('ascii') === 'GIF87a' ||
      buffer.subarray(0, 6).toString('ascii') === 'GIF89a')
  ) {
    detected = 'image/gif';
  }
  // WEBP: RIFF....WEBP
  else if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    detected = 'image/webp';
  }
  // PDF: %PDF-
  else if (buffer.length >= 5 && buffer.subarray(0, 5).toString('ascii') === '%PDF-') {
    detected = 'application/pdf';
  }

  if (!detected) return null;

  const normalizedAllowed = new Set(Array.from(allowedMimes, (m) => normalizeMime(m)));
  return normalizedAllowed.has(detected) ? detected : null;
}

/**
 * Strips path separators, control bytes, and quotes for safe Content-Disposition filenames.
 */
export function sanitizeDownloadFilename(rawName?: string | null, fallback = 'document'): string {
  const base = String(rawName || '')
    .split(/[/\\]/)
    .pop() || '';
  const cleaned = base
    .replace(/[\r\n\t\x00-\x1f\x7f"';:]/g, '_')
    .trim()
    .slice(0, 180);
  return cleaned || fallback;
}
