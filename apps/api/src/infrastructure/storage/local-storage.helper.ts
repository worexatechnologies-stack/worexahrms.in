import * as path from 'path';
import * as fs from 'fs';

const API_ASSETS_ROOT = path.resolve(process.cwd(), 'assets');

export function resolveAssetPath(filename: string): string | null {
  const safeName = path.basename(filename);
  const full = path.join(API_ASSETS_ROOT, safeName);
  return fs.existsSync(full) ? full : null;
}
