import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

let tempDir: string;
let prevCwd: string;

beforeAll(() => {
  prevCwd = process.cwd();
  tempDir = mkdtempSync(join(tmpdir(), 'fr-cards-add-test-'));
  // config resolves data/ and migrations/ against cwd at import time.
  cpSync(join(prevCwd, 'migrations'), join(tempDir, 'migrations'), { recursive: true });
  process.chdir(tempDir);
});

afterAll(() => {
  process.chdir(prevCwd);
  rmSync(tempDir, { recursive: true, force: true });
});

describe('add --lemma', () => {
  it('rejects a whitespace-only lemma, naming the field, and writes no card', async () => {
    const db = await import('../core/db.ts');
    const { addCommand } = await import('./add.ts');

    await expect(addCommand({ lemma: '   ', pos: 'noun' })).rejects.toThrow(/"lemma"/);
    const { n } = db.getDb().prepare('SELECT count(*) AS n FROM cards').get() as { n: number };
    expect(n).toBe(0);
  });

  it('trims a padded lemma', async () => {
    const db = await import('../core/db.ts');
    const { addCommand } = await import('./add.ts');

    await addCommand({ lemma: '  chat ', pos: 'noun', gender: 'm' });
    expect(db.findCardByLemmaPos('chat', 'noun')).toMatchObject({
      lemma: 'chat',
      lemma_display: 'chat',
    });
  });
});
