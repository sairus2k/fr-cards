import { Hono } from 'hono';
import { z } from 'zod';
import { setGoal } from '../core/grammar-progress.ts';

const GoalBody = z.object({
  level: z.enum(['A1', 'A2', 'B1']),
  target_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  exam: z.string().optional(),
});

export function goalRoutes(): Hono {
  const app = new Hono();

  app.put('/', async (c) => {
    const body = GoalBody.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: 'Invalid goal' }, 422);
    const { level, target_date, exam } = body.data;
    // Same default as `fr-cards goal set`.
    const goal = { level, exam: exam?.trim() || `DELF ${level}`, targetDate: target_date };
    try {
      setGoal(goal);
    } catch (err) {
      // setGoal rejects dates that match the pattern but do not exist, such as 2027-02-30.
      return c.json({ error: (err as Error).message }, 422);
    }
    return c.json({ level: goal.level, exam: goal.exam, target_date: goal.targetDate });
  });

  return app;
}
