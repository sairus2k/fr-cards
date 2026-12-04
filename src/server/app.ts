import { join } from 'node:path';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { claudeCodeOcr } from '../adapters/ocr/claude-code.ts';
import type { OcrProvider } from '../adapters/ocr/types.ts';
import { getDb } from '../core/db.ts';
import { booksRoutes } from './books.ts';
import { materialsRoutes } from './materials.ts';

export interface AppOptions {
  /** Directory with the built PWA; omitted in development, where Vite serves it. */
  webRoot?: string;
  /** Recognizes photos and extracts words; replaced in tests. */
  ocr?: OcrProvider;
}

// No authentication in the app: access is restricted in front of it, at the proxy and network.
export function createApp({ webRoot, ocr = claudeCodeOcr }: AppOptions = {}): Hono {
  const app = new Hono();

  app.get('/api/health', (c) => {
    try {
      const { n } = getDb().prepare('SELECT count(*) AS n FROM _migrations').get() as {
        n: number;
      };
      return c.json({ status: 'ok', migrations: n });
    } catch {
      return c.json({ status: 'error' }, 503);
    }
  });

  app.route('/api/books', booksRoutes(ocr));
  app.route('/api/materials', materialsRoutes(ocr));

  app.all('/api/*', (c) => c.json({ error: 'not found' }, 404));

  if (webRoot) {
    app.use('*', serveStatic({ root: webRoot }));
    // Client-side routes (/topics, /words…) all load the app shell.
    app.get('*', serveStatic({ path: join(webRoot, 'index.html') }));
  }

  return app;
}
