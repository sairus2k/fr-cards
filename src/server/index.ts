import { existsSync } from 'node:fs';
import { serve } from '@hono/node-server';
import { anki } from '../adapters/anki/connect.ts';
import { llmProviders } from '../adapters/llm/index.ts';
import { migrate } from '../core/db.ts';
import { seedGrammarCatalog } from '../core/grammar.ts';
import { refreshHardWord } from '../core/hard-word.ts';
import { countStoredPdfPages } from '../core/materials.ts';
import { config } from '../lib/config.ts';
import { log } from '../lib/log.ts';
import { createApp } from './app.ts';
import { retryPending } from './finalize.ts';

const RETRY_INTERVAL_MS = 10 * 60 * 1000;

migrate();
seedGrammarCatalog();
// PDFs uploaded before page counts were stored; cheap once they are all counted.
void countStoredPdfPages();

const providers = llmProviders();
const app = createApp({
  ...providers,
  webRoot: existsSync(config.webRoot) ? config.webRoot : undefined,
});

serve({ fetch: app.fetch, port: config.port }, ({ port }) => {
  log.info(`fr-cards server on http://localhost:${port}`);
});

// Anki may be down when a card is accepted; accepted cards wait in the database until it is back.
setInterval(() => void retryPending(), RETRY_INTERVAL_MS).unref();

// Cheap while the week's word stands: Anki is only asked once the week is over or a push is owed.
void refreshHardWord(anki, providers.hints);
setInterval(() => void refreshHardWord(anki, providers.hints), RETRY_INTERVAL_MS).unref();
