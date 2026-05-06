import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

let tempDir: string;
let prevCwd: string;

beforeAll(async () => {
  prevCwd = process.cwd();
  tempDir = mkdtempSync(join(tmpdir(), 'fr-cards-test-'));
  // Symlink migrations so config picks them up via cwd-relative paths.
  const { cpSync } = await import('node:fs');
  cpSync(join(prevCwd, 'migrations'), join(tempDir, 'migrations'), { recursive: true });
  process.chdir(tempDir);
});

afterAll(() => {
  process.chdir(prevCwd);
  rmSync(tempDir, { recursive: true, force: true });
});

describe('db', () => {
  it('migrate is idempotent and supports CRUD', async () => {
    const { migrate, upsertCard, findCardByLemmaPos, addSource, getSources, counts } = await import(
      './db.js'
    );
    migrate();
    migrate();
    upsertCard({
      uid: 'aaa111',
      lemma: 'chat',
      lemma_display: 'le chat',
      pos: 'noun',
      gender: 'm',
      sentence: 'Le chat dort.',
      translation: 'кот',
      status: 'reviewed',
    });
    const found = findCardByLemmaPos('chat', 'noun');
    expect(found?.uid).toBe('aaa111');
    addSource('aaa111', 'Alter Ego A1, p.42');
    addSource('aaa111', 'Alter Ego A1, p.42'); // dedup
    expect(getSources('aaa111')).toEqual(['Alter Ego A1, p.42']);
    expect(counts().reviewed).toBe(1);
  });
});
