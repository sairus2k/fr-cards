import { existsSync } from 'node:fs';
import { serve } from '@hono/node-server';
import { migrate } from '../core/db.ts';
import { seedGrammarCatalog } from '../core/grammar.ts';
import { config } from '../lib/config.ts';
import { log } from '../lib/log.ts';
import { createApp } from './app.ts';

migrate();
seedGrammarCatalog();

const app = createApp({ webRoot: existsSync(config.webRoot) ? config.webRoot : undefined });

serve({ fetch: app.fetch, port: config.port }, ({ port }) => {
  log.info(`fr-cards server on http://localhost:${port}`);
});
