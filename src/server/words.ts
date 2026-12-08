import { createReadStream, existsSync } from 'node:fs';
import { extname } from 'node:path';
import { Readable } from 'node:stream';
import { Hono } from 'hono';
import { getMediaByKind } from '../core/db.ts';
import { getWord, listWords } from '../core/words.ts';
import { resolveMediaPath } from '../lib/cache.ts';

const TYPES: Record<string, string> = {
  '.mp3': 'audio/mpeg',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

// Word audio is not served here: /api/review/audio/:uid fetches it on demand.
const KINDS = new Set(['sentence_audio', 'image']);

export function wordsRoutes(): Hono {
  const app = new Hono();

  app.get('/', (c) => c.json(listWords()));

  app.get('/:uid', (c) => {
    const word = getWord(c.req.param('uid'));
    return word ? c.json(word) : c.json({ error: 'Word not found' }, 404);
  });

  app.get('/:uid/media/:kind', (c) => {
    const kind = c.req.param('kind');
    const row = KINDS.has(kind)
      ? getMediaByKind(c.req.param('uid'), kind as 'sentence_audio' | 'image')
      : undefined;
    const path = row && resolveMediaPath(row.path);
    if (!path || !existsSync(path)) return c.json({ error: 'Media not found' }, 404);
    return new Response(Readable.toWeb(createReadStream(path)) as ReadableStream, {
      headers: {
        'content-type': TYPES[extname(path).toLowerCase()] ?? 'application/octet-stream',
      },
    });
  });

  return app;
}
