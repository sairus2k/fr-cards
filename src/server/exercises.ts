import { Hono } from 'hono';
import { z } from 'zod';
import type { ExerciseGenerator } from '../adapters/exercises/types.ts';
import { answerCurrent, ExerciseError, getSession, startSession } from '../core/exercises.ts';

const StartBody = z.object({ aspect_id: z.string().min(1) });
// answer: null is «Не знаю».
const AnswerBody = z.object({ answer: z.string().nullable() });

export function exercisesRoutes(generator: ExerciseGenerator): Hono {
  const app = new Hono();

  app.onError((err, c) => {
    if (err instanceof ExerciseError) return c.json({ error: err.message }, err.status);
    throw err;
  });

  app.post('/sessions', async (c) => {
    const body = StartBody.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: 'Invalid request' }, 422);
    return c.json(await startSession(body.data.aspect_id, generator), 201);
  });

  app.get('/sessions/:id', (c) => c.json(getSession(c.req.param('id'))));

  app.post('/sessions/:id/answer', async (c) => {
    const body = AnswerBody.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: 'Invalid answer' }, 422);
    return c.json(answerCurrent(c.req.param('id'), body.data.answer));
  });

  return app;
}
