import { existsSync } from 'node:fs';
import { serve } from '@hono/node-server';
import { migrate } from '../core/db.ts';
import { config } from '../lib/config.ts';
import { log } from '../lib/log.ts';
import { createApp } from './app.ts';

const access =
  config.cfAccessTeamDomain && config.cfAccessAud
    ? { teamDomain: config.cfAccessTeamDomain, audience: config.cfAccessAud }
    : undefined;

if (!access) {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('CF_ACCESS_TEAM_DOMAIN and CF_ACCESS_AUD must be set in production');
  }
  log.warn('Cloudflare Access check is off: CF_ACCESS_TEAM_DOMAIN / CF_ACCESS_AUD not set');
}

migrate();

const app = createApp({
  access,
  webRoot: existsSync(config.webRoot) ? config.webRoot : undefined,
});

serve({ fetch: app.fetch, port: config.port }, ({ port }) => {
  log.info(`fr-cards server on http://localhost:${port}`);
});
