import { join } from 'node:path';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { getDb } from '../core/db.ts';

export interface AppOptions {
  /** Directory with the built PWA; omitted in development, where Vite serves it. */
  webRoot?: string;
}

// No authentication in the app: access is restricted in front of it, at the proxy and network.
export function createApp({ webRoot }: AppOptions = {}): Hono {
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

  app.all('/api/*', (c) => c.json({ error: 'not found' }, 404));

  if (webRoot) {
    app.use('*', serveStatic({ root: webRoot }));
    // Client-side routes (/topics, /words…) all load the app shell.
    app.get('*', serveStatic({ path: join(webRoot, 'index.html') }));
  }

  return app;
}
