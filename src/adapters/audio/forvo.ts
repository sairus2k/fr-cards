import { cleanForvoAudio } from '../../lib/audio-cleanup.ts';
import { cachePath, writeCache } from '../../lib/cache.ts';
import { config } from '../../lib/config.ts';
import { sha1 } from '../../lib/hash.ts';
import type { AudioResult, WordAudioProvider } from './types.ts';

interface ForvoItem {
  id: number;
  pathmp3: string;
  pathogg: string;
  num_positive_votes: number;
  num_votes: number;
}

interface ForvoResponse {
  items?: ForvoItem[];
}

export const forvoWordAudio: WordAudioProvider = {
  id: 'forvo',
  async fetch(lemma: string, _display?: string): Promise<AudioResult | null> {
    if (!config.forvoApiKey) return null;
    const cacheKey = `forvo:fr:${lemma}`;
    const cf = cachePath('audio/words', cacheKey);
    if (cf.hit) return { path: cf.path, hash: cf.hash, provider: 'forvo' };

    const url =
      `https://apifree.forvo.com/key/${encodeURIComponent(config.forvoApiKey)}/format/json/` +
      `action/word-pronunciations/word/${encodeURIComponent(lemma)}/language/fr/order/rate-desc`;
    const res = await fetch(url);
    if (!res.ok) {
      // Forvo returns 400 for "not found" sometimes; treat any failure as miss.
      return null;
    }
    const body = (await res.json()) as ForvoResponse;
    const item = body.items?.[0];
    if (!item) return null;

    const audio = await fetch(item.pathogg);
    if (!audio.ok) return null;
    const buf = Buffer.from(await audio.arrayBuffer());
    const cleaned = await cleanForvoAudio(buf);
    writeCache(cf.path, cleaned);
    return { path: cf.path, hash: sha1(cacheKey), provider: 'forvo' };
  },
};
