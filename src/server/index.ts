import { existsSync } from 'node:fs';
import { serve } from '@hono/node-server';
import { llmProviders } from '../adapters/llm/index.ts';
import { migrate } from '../core/db.ts';
import { seedGrammarCatalog } from '../core/grammar.ts';
import { config } from '../lib/config.ts';
import { log } from '../lib/log.ts';
import { createApp } from './app.ts';
import { retryPending } from './finalize.ts';

const RETRY_INTERVAL_MS = 10 * 60 * 1000;

migrate();
seedGrammarCatalog();

const app = createApp({
  ...llmProviders(),
  webRoot: existsSync(config.webRoot) ? config.webRoot : undefined,
});

serve({ fetch: app.fetch, port: config.port }, ({ port }) => {
  log.info(`fr-cards server on http://localhost:${port}`);
});

// Anki may be down when a card is accepted; accepted cards wait in the database until it is back.
setInterval(() => void retryPending(), RETRY_INTERVAL_MS).unref();
