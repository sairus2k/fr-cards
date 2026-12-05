import { Hono } from 'hono';
import { z } from 'zod';
import type { ComprehensionGenerator } from '../adapters/comprehension/types.ts';
import { answerCurrent, ComprehensionError, getTest, startTest } from '../core/comprehension.ts';

const StartBody = z.object({ material_id: z.string().min(1) });
const AnswerBody = z.object({ choice: z.number().int() });

export function comprehensionRoutes(generator: ComprehensionGenerator): Hono {
  const app = new Hono();

  app.onError((err, c) => {
    if (err instanceof ComprehensionError) return c.json({ error: err.message }, err.status);
    throw err;
  });

  // Returns the material's test, building it on the first call.
  app.post('/tests', async (c) => {
    const body = StartBody.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: 'Invalid request' }, 422);
    return c.json(await startTest(body.data.material_id, generator));
  });

  app.get('/tests/:id', (c) => c.json(getTest(c.req.param('id'))));

  app.post('/tests/:id/answer', async (c) => {
    const body = AnswerBody.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: 'Invalid answer' }, 422);
    return c.json(answerCurrent(c.req.param('id'), body.data.choice));
  });

  return app;
}
