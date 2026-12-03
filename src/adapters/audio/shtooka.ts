import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { execa } from 'execa';
import { cachePath, writeCache } from '../../lib/cache.ts';
import { config } from '../../lib/config.ts';
import { log } from '../../lib/log.ts';
import type { AudioResult, WordAudioProvider } from './types.ts';

interface ShtookaIndex {
  /** lowercased SWAC_TEXT → flac filename */
  displayMap: Map<string, string>;
  /** lowercased SWAC_ALPHAIDX → flac filename */
  lemmaMap: Map<string, string>;
}

let indexCache: ShtookaIndex | null = null;

function loadIndex(): ShtookaIndex {
  if (indexCache) return indexCache;
  const displayMap = new Map<string, string>();
  const lemmaMap = new Map<string, string>();
  const indexPath = resolve(config.shtookaDataPath, 'index.tags.txt');
  if (!existsSync(indexPath)) {
    log.warn({ path: indexPath }, 'shtooka index not found; provider returns null for all lookups');
    indexCache = { displayMap, lemmaMap };
    return indexCache;
  }
  const text = readFileSync(indexPath, 'utf8');
  let currentFile: string | null = null;
  for (const rawLine of text.split('\n')) {
    const line = rawLine.trim();
    if (line.length === 0) continue;
    if (line.startsWith('[') && line.endsWith(']')) {
      const section = line.slice(1, -1);
      currentFile = section.endsWith('.flac') ? section : null;
      continue;
    }
    if (!currentFile) continue;
    const eq = line.indexOf('=');
    if (eq < 0) continue;
    const key = line.slice(0, eq);
    const value = line.slice(eq + 1).trim();
    if (value.length === 0) continue;
    if (key === 'SWAC_TEXT') {
      const k = value.toLowerCase();
      if (!displayMap.has(k)) displayMap.set(k, currentFile);
    } else if (key === 'SWAC_ALPHAIDX') {
      const k = value.toLowerCase();
      if (!lemmaMap.has(k)) lemmaMap.set(k, currentFile);
    }
  }
  indexCache = { displayMap, lemmaMap };
  return indexCache;
}

async function transcodeFlacToMp3(flacPath: string): Promise<Buffer> {
  const result = await execa(
    'ffmpeg',
    [
      '-loglevel',
      'error',
      '-hide_banner',
      '-i',
      flacPath,
      '-ac',
      '1',
      '-c:a',
      'libmp3lame',
      '-q:a',
      '4',
      '-f',
      'mp3',
      'pipe:1',
    ],
    { encoding: 'buffer' },
  );
  return result.stdout as Buffer;
}

export const shtookaWordAudio: WordAudioProvider = {
  id: 'shtooka',
  async fetch(lemma: string, display?: string): Promise<AudioResult | null> {
    const { displayMap, lemmaMap } = loadIndex();
    const flac =
      (display ? displayMap.get(display.toLowerCase()) : undefined) ??
      lemmaMap.get(lemma.toLowerCase());
    if (!flac) return null;

    const cacheKey = `shtooka:${flac}`;
    const cf = cachePath('audio/words', cacheKey);
    if (cf.hit) return { path: cf.path, hash: cf.hash, provider: 'shtooka' };

    const flacPath = resolve(config.shtookaDataPath, flac);
    if (!existsSync(flacPath)) {
      log.warn({ flac }, 'shtooka index entry exists but flac file is missing');
      return null;
    }
    const mp3 = await transcodeFlacToMp3(flacPath);
    writeCache(cf.path, mp3);
    return { path: cf.path, hash: cf.hash, provider: 'shtooka' };
  },
};
