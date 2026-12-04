import { cpSync, existsSync, mkdtempSync, readdirSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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

  it('answers 404 for unknown API routes', async () => {
    const { createApp } = await import('./app.ts');
    expect((await createApp().request('/api/anything')).status).toBe(404);
  });
});
