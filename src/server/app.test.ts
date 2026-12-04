import { cpSync, existsSync, mkdtempSync, readdirSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

let tempDir: string;
let prevCwd: string;

beforeAll(() => {
  prevCwd = process.cwd();
  // realpath: on macOS tmpdir() is a symlink, while process.cwd() returns the resolved path.
  tempDir = realpathSync(mkdtempSync(join(tmpdir(), 'fr-cards-server-')));
  cpSync(join(prevCwd, 'migrations'), join(tempDir, 'migrations'), { recursive: true });
  process.chdir(tempDir);
});

afterAll(() => {
  process.chdir(prevCwd);
  rmSync(tempDir, { recursive: true, force: true });
});

const TEAM = 'team.cloudflareaccess.com';
const AUD = 'test-aud';

async function accessKeys() {
  const { privateKey, publicKey } = await generateKeyPair('RS256');
  const jwk = { ...(await exportJWK(publicKey)), kid: 'k1', alg: 'RS256' };
  const sign = (aud: string) =>
    new SignJWT({ email: 'owner@example.com' })
      .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
      .setIssuer(`https://${TEAM}`)
      .setAudience(aud)
      .setIssuedAt()
      .setExpirationTime('5m')
      .sign(privateKey);
  return { keys: createLocalJWKSet({ keys: [jwk] }), sign };
}

describe('server', () => {
  it('health reports the migrations applied to the CLI database file', async () => {
    const { migrate } = await import('../core/db.ts');
    const { config } = await import('../lib/config.ts');
    const { createApp } = await import('./app.ts');
    migrate();

    const res = await createApp().request('/api/health');

    expect(res.status).toBe(200);
    const migrations = readdirSync(join(tempDir, 'migrations')).filter((f) => f.endsWith('.sql'));
    expect(await res.json()).toEqual({ status: 'ok', migrations: migrations.length });
    expect(config.dbPath).toBe(join(tempDir, 'data/cards.db'));
    expect(existsSync(config.dbPath)).toBe(true);
  });

  it('health needs no Access token, other API routes do', async () => {
    const { createApp } = await import('./app.ts');
    const { keys } = await accessKeys();
    const app = createApp({ access: { teamDomain: TEAM, audience: AUD, keys } });

    expect((await app.request('/api/health')).status).toBe(200);
    expect((await app.request('/api/anything')).status).toBe(401);
  });

  it('accepts a token for the application audience and rejects another audience', async () => {
    const { createApp } = await import('./app.ts');
    const { keys, sign } = await accessKeys();
    const app = createApp({ access: { teamDomain: TEAM, audience: AUD, keys } });
    const call = async (aud: string) =>
      app.request('/api/anything', { headers: { 'Cf-Access-Jwt-Assertion': await sign(aud) } });

    // 404 means the request got past the Access check to the router.
    expect((await call(AUD)).status).toBe(404);
    expect((await call('other-app')).status).toBe(401);
  });
});
