import { Hono } from 'hono';
import { z } from 'zod';
import {
  appendTextbookPart,
  finishTextbook,
  getTextbook,
  startTextbook,
  TextbookError,
} from '../core/textbooks.ts';

/** A textbook PDF arrives in parts: start with its name and size, send the parts, then finish. */
export function textbooksRoutes(): Hono {
  const app = new Hono();

  app.onError((err, c) => {
    if (err instanceof TextbookError) return c.json({ error: err.message }, err.status);
    throw err;
  });

  app.post('/', async (c) => {
    const body = z
      .object({ name: z.string(), size: z.number() })
      .safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: 'Invalid textbook' }, 422);
    return c.json(startTextbook(body.data), 201);
  });

  app.get('/:id', (c) => c.json(getTextbook(c.req.param('id'))));

  // The raw part is the body; a refused offset answers 409 with where to resume.
  app.put('/:id/parts', async (c) => {
    const offset = Number(c.req.query('offset'));
    if (!Number.isInteger(offset) || offset < 0) return c.json({ error: 'Invalid offset' }, 422);
    const id = c.req.param('id');
    const data = new Uint8Array(await c.req.arrayBuffer());
    try {
      return c.json(appendTextbookPart(id, offset, data));
    } catch (err) {
      if (err instanceof TextbookError && err.status === 409) {
        return c.json({ error: err.message, textbook: getTextbook(id) }, 409);
      }
      throw err;
    }
  });

  app.post('/:id/finish', async (c) => c.json(await finishTextbook(c.req.param('id'))));

  return app;
}
