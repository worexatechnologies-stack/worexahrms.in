import { BadRequestException } from '@nestjs/common';

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export interface SanitizePayloadOptions {
  maxDepth?: number;
  maxKeys?: number;
  maxArrayLength?: number;
  maxStringLength?: number;
}

/**
 * Recursively strips prototype-pollution keys (`__proto__`, `constructor`, `prototype`)
 * and enforces strict nesting depth, key-count, array-length, and string-length limits.
 */
export function sanitizeStructuredPayload<T = unknown>(
  value: T,
  options: SanitizePayloadOptions = {},
  depth = 0,
): T {
  const maxDepth = options.maxDepth ?? 8;
  const maxKeys = options.maxKeys ?? 150;
  const maxArrayLength = options.maxArrayLength ?? 500;
  const maxStringLength = options.maxStringLength ?? 65536;

  if (depth > maxDepth) {
    throw new BadRequestException('Request payload exceeds maximum nesting depth.');
  }

  if (value === null || value === undefined) return value;

  if (typeof value === 'string') {
    return (value.length > maxStringLength ? value.slice(0, maxStringLength) : value) as T;
  }

  if (typeof value === 'number' || typeof value === 'boolean' || value instanceof Date) {
    return value;
  }

  if (Array.isArray(value)) {
    if (value.length > maxArrayLength) {
      throw new BadRequestException('Request payload array exceeds maximum length.');
    }
    return value.map((item) =>
      sanitizeStructuredPayload(item, options, depth + 1),
    ) as unknown as T;
  }

  if (typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>);
    if (entries.length > maxKeys) {
      throw new BadRequestException('Request payload object contains too many keys.');
    }
    const clean: Record<string, unknown> = {};
    for (const [k, v] of entries) {
      if (FORBIDDEN_KEYS.has(k)) continue;
      clean[k] = sanitizeStructuredPayload(v, options, depth + 1);
    }
    return clean as T;
  }

  return value;
}

/**
 * Validates performance review ratings as a bounded flat map of criteria -> finite numeric score (0..5)
 * or short bounded label.
 */
export function sanitizeReviewRatings(raw: unknown): Record<string, number | string> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  const entries = Object.entries(raw as Record<string, unknown>);
  if (entries.length > 30) {
    throw new BadRequestException('ratings cannot exceed 30 entries.');
  }
  const clean: Record<string, number | string> = {};
  for (const [k, v] of entries) {
    if (FORBIDDEN_KEYS.has(k)) continue;
    const key = String(k).trim().slice(0, 80);
    if (!key) continue;
    if (typeof v === 'number' || (typeof v === 'string' && v.trim() !== '' && !Number.isNaN(Number(v)))) {
      const n = Number(v);
      if (!Number.isFinite(n)) continue;
      clean[key] = Math.max(0, Math.min(5, n));
    } else if (typeof v === 'string') {
      clean[key] = v.trim().slice(0, 120);
    }
  }
  return clean;
}
