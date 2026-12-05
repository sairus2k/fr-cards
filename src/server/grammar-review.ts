import { Hono } from 'hono';
import { z } from 'zod';
import { applyFindings, GrammarReviewError, getGrammarReview } from '../core/grammar-review.ts';

const ApplyBody = z.object({
  items: z.array(z.object({ id: z.number().int(), action: z.enum(['topic', 'lexis']).optional() })),
});

export function grammarReviewRoutes(): Hono {
  const app = new Hono();

  app.onError((err, c) => {
    if (err instanceof GrammarReviewError) return c.json({ error: err.message }, err.status);
    throw err;
  });

  // Without ?material the oldest material that still has findings waiting.
  app.get('/', (c) => c.json(getGrammarReview(c.req.query('material') || undefined)));

  app.post('/:material/apply', async (c) => {
    const body = ApplyBody.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: 'Invalid request' }, 422);
    return c.json(applyFindings(c.req.param('material'), body.data.items));
  });

  return app;
}
