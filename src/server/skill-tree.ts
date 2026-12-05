import { Hono } from 'hono';
import { getSkillTree } from '../core/skill-tree.ts';

export function skillTreeRoutes(): Hono {
  const app = new Hono();
  app.get('/', (c) => c.json(getSkillTree()));
  return app;
}
