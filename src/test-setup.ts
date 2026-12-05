import { cpSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll } from 'vitest';

// `config` freezes its paths from the cwd on first import, and many tests import it (through an
// adapter) before their own beforeAll moves to a temp dir. Without this, those tests open the
// real data/cards.db, race each other on it, and wipe tables in it. The cwd also decides which
// .env is loaded, so the temp dir keeps real API keys out of the tests.
const repo = process.cwd();
const dir = realpathSync(mkdtempSync(join(tmpdir(), 'fr-cards-test-')));
cpSync(join(repo, 'migrations'), join(dir, 'migrations'), { recursive: true });
process.chdir(dir);

// Process env is never overridden by .env, so a stray real service is unreachable even if a test
// forgets to inject a fake.
process.env.ANKI_CONNECT_URL = 'http://127.0.0.1:1';
process.env.CLAUDE_BIN = '/nonexistent/claude';
process.env.OPENROUTER_API_KEY = '';

afterAll(() => {
  process.chdir(repo);
  rmSync(dir, { recursive: true, force: true });
});
