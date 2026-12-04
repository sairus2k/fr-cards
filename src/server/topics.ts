import { Hono } from 'hono';
import { getTopicsOverview } from '../core/topics.ts';

export function topicsRoutes(): Hono {
  const app = new Hono();
  app.get('/', (c) => c.json(getTopicsOverview()));
  return app;
}
