import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { config } from './config.ts';
import { sha1 } from './hash.ts';

export type MediaCategory = 'audio/words' | 'audio/sentences' | 'images';

const EXT: Record<MediaCategory, string> = {
  'audio/words': 'mp3',
  'audio/sentences': 'mp3',
  images: 'jpg',
};

export interface CachedFile {
  hash: string;
  path: string;
  hit: boolean;
}

export function cachePath(category: MediaCategory, hashInput: string, ext?: string): CachedFile {
  const hash = sha1(hashInput);
  const finalExt = ext ?? EXT[category];
  const path = resolve(config.mediaDir, category, `${hash}.${finalExt}`);
  return { hash, path, hit: existsSync(path) };
}

export function writeCache(path: string, data: Buffer | Uint8Array): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, data);
}

// media.path is stored relative to dataDir so the database stays valid when the data
// directory moves (e.g. into the container at /app/data).
export function toMediaPath(absolutePath: string): string {
  return relative(config.dataDir, absolutePath);
}

export function resolveMediaPath(storedPath: string): string {
  return resolve(config.dataDir, storedPath);
}
