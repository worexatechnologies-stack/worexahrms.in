import { Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';

export const STORAGE_URI_PREFIX = 'storage://';

const MIME_EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'application/pdf': 'pdf',
};

export interface StoredObjectResult {
  storageKey: string;
  sizeBytes: number;
  sha256: string;
}

export function resolveDefaultStorageRoot(envRoot?: string | null): string {
  const configured = String(envRoot || '').trim();
  if (configured) return path.resolve(configured);

  const cwd = process.cwd();
  // Support running from monorepo root or from apps/api workspace root.
  const monorepoApiDir = path.resolve(cwd, 'apps/api');
  if (fs.existsSync(path.join(monorepoApiDir, 'package.json'))) {
    return path.resolve(monorepoApiDir, 'storage');
  }
  return path.resolve(cwd, 'storage');
}

export function isStorageKey(value?: string | null): boolean {
  return typeof value === 'string' && value.startsWith(STORAGE_URI_PREFIX);
}

export function parseDataUrl(
  raw?: string | null,
): { mime: string; bytes: Buffer } | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  const match = trimmed.match(/^data:([^;,\s]+);base64,([\s\S]+)$/);
  if (!match) return null;
  const mime = match[1].trim().toLowerCase();
  const payload = match[2].replace(/\s+/g, '');
  if (!payload) return null;
  const bytes = Buffer.from(payload, 'base64');
  if (!bytes.length) return null;
  return { mime, bytes };
}

@Injectable()
export class FileStorageService {
  private readonly logger = new Logger(FileStorageService.name);
  readonly storageRoot: string;

  constructor(
    @Optional() private readonly configService?: ConfigService,
    @Optional() customRoot?: string,
  ) {
    const envRoot =
      customRoot ??
      this.configService?.get<string>('FILE_STORAGE_ROOT') ??
      process.env.FILE_STORAGE_ROOT;
    this.storageRoot = resolveDefaultStorageRoot(envRoot);
  }

  private sanitizeSegment(raw: string, fallback = 'default'): string {
    const cleaned = String(raw || '')
      .trim()
      .replace(/[^a-zA-Z0-9._-]/g, '_')
      .replace(/\.{2,}/g, '_')
      .replace(/^[.-]+/, '');
    if (!cleaned || cleaned === '.' || cleaned === '..') return fallback;
    return cleaned.slice(0, 100);
  }

  private extForMime(mime: string): string {
    return MIME_EXTENSIONS[String(mime || '').trim().toLowerCase()] || 'bin';
  }

  resolveStoragePath(storageKey: string): string | null {
    if (!isStorageKey(storageKey)) return null;
    const rel = storageKey.slice(STORAGE_URI_PREFIX.length);
    if (!rel || rel.includes('\0') || rel.includes('\\')) return null;

    const segments = rel.split('/');
    if (segments.length < 2) return null;
    for (const seg of segments) {
      if (!seg || seg === '.' || seg === '..' || !/^[a-zA-Z0-9._-]+$/.test(seg)) {
        return null;
      }
    }

    const full = path.resolve(this.storageRoot, ...segments);
    if (!full.startsWith(`${this.storageRoot}${path.sep}`)) {
      return null;
    }
    return full;
  }

  async putObject(
    segments: string[],
    bytes: Buffer,
  ): Promise<StoredObjectResult> {
    if (!bytes || !Buffer.isBuffer(bytes) || bytes.length === 0) {
      throw new Error('Cannot store an empty binary payload.');
    }
    const safeSegments = segments.map((s) => this.sanitizeSegment(s));
    const storageKey = `${STORAGE_URI_PREFIX}${safeSegments.join('/')}`;
    const targetPath = this.resolveStoragePath(storageKey);
    if (!targetPath) {
      throw new Error('Invalid storage target path.');
    }

    const dir = path.dirname(targetPath);
    await fs.promises.mkdir(dir, { recursive: true, mode: 0o750 });

    const tmpPath = path.join(dir, `.tmp-${crypto.randomUUID()}`);
    try {
      await fs.promises.writeFile(tmpPath, bytes, { mode: 0o640 });
      await fs.promises.rename(tmpPath, targetPath);
    } catch (err) {
      await fs.promises.unlink(tmpPath).catch(() => undefined);
      throw err;
    }

    const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
    return {
      storageKey,
      sizeBytes: bytes.length,
      sha256,
    };
  }

  async saveAvatar(
    companyId: string,
    bytes: Buffer,
    mime = 'image/jpeg',
  ): Promise<StoredObjectResult> {
    const ext = this.extForMime(mime);
    const filename = `${crypto.randomUUID()}.${ext}`;
    return this.putObject(['avatars', companyId, filename], bytes);
  }

  async saveOnboardingDocument(
    companyId: string,
    employeeId: string,
    docId: string,
    mime: string,
    bytes: Buffer,
  ): Promise<StoredObjectResult> {
    const ext = this.extForMime(mime);
    const filename = `${this.sanitizeSegment(docId, crypto.randomUUID())}.${ext}`;
    return this.putObject(['onboarding', companyId, employeeId, filename], bytes);
  }

  async readBytes(storageKey: string): Promise<Buffer | null> {
    const full = this.resolveStoragePath(storageKey);
    if (!full) return null;
    try {
      const stat = await fs.promises.stat(full);
      if (!stat.isFile()) return null;
      return await fs.promises.readFile(full);
    } catch (err: any) {
      if (err?.code !== 'ENOENT') {
        this.logger.warn(
          `Failed reading stored object ${storageKey}: ${err?.message || err}`,
        );
      }
      return null;
    }
  }

  async delete(storageKey?: string | null): Promise<void> {
    if (!storageKey || !isStorageKey(storageKey)) return;
    const full = this.resolveStoragePath(storageKey);
    if (!full) return;
    try {
      await fs.promises.unlink(full);
    } catch (err: any) {
      if (err?.code !== 'ENOENT') {
        this.logger.warn(
          `Failed deleting stored object ${storageKey}: ${err?.message || err}`,
        );
      }
    }
  }

  async deleteMany(keys: Iterable<string | null | undefined>): Promise<void> {
    const list = Array.from(keys).filter((k): k is string => Boolean(k && isStorageKey(k)));
    if (list.length === 0) return;
    await Promise.allSettled(list.map((k) => this.delete(k)));
  }
}
