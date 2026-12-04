import { createReadStream, existsSync } from 'node:fs';
import { Readable } from 'node:stream';
import { Hono } from 'hono';
import { z } from 'zod';
import { deckFor } from '../cli/push.ts';
import { getCard } from '../core/db.ts';
import {
  acceptCard,
  acceptRemaining,
  editCard,
  getReviewQueue,
  ReviewError,
  skipCard,
} from '../core/review.ts';
import type { CardRow } from '../core/schema.ts';

export interface ReviewDeps {
  /** Enriches and pushes accepted cards; not awaited, a failure leaves the cards for the retry. */
  finalize: (uids: string[]) => Promise<void>;
  /** Makes sure the card has word audio and returns its file. */
  wordAudio: (card: CardRow) => Promise<string>;
}

const EditBody = z.object({
  lemma_display: z.string(),
  translation: z.string().nullable(),
  sentence: z.string().nullable(),
});

function view() {
  const queue = getReviewQueue();
  return {
    ...queue,
    current: queue.current && { ...queue.current, deck: deckFor(queue.current.book) },
  };
}

export function reviewRoutes({ finalize, wordAudio }: ReviewDeps): Hono {
  const app = new Hono();

  app.onError((err, c) => {
    if (err instanceof ReviewError) return c.json({ error: err.message }, err.status);
    throw err;
  });

  const finalizeInBackground = (uids: string[]) => {
    if (uids.length > 0) void finalize(uids);
  };

  app.get('/', (c) => c.json(view()));

  app.get('/audio/:uid', async (c) => {
    const card = getCard(c.req.param('uid'));
    if (!card) return c.json({ error: 'Card not found' }, 404);
    const path = await wordAudio(card);
    if (!existsSync(path)) return c.json({ error: 'Audio not found' }, 404);
    return new Response(Readable.toWeb(createReadStream(path)) as ReadableStream, {
      headers: { 'content-type': 'audio/mpeg' },
    });
  });

  app.post('/:material/accept-all', (c) => {
    finalizeInBackground(acceptRemaining(c.req.param('material')));
    return c.json(view());
  });

  app.post('/:material/:uid/accept', (c) => {
    finalizeInBackground(acceptCard(c.req.param('material'), c.req.param('uid')));
    return c.json(view());
  });

  app.post('/:material/:uid/skip', (c) => {
    skipCard(c.req.param('material'), c.req.param('uid'));
    return c.json(view());
  });

  app.patch('/:material/:uid', async (c) => {
    const body = EditBody.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: 'Invalid card' }, 422);
    editCard(c.req.param('material'), c.req.param('uid'), body.data);
    return c.json(view());
  });

  return app;
}
