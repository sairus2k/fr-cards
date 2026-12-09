import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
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
      './db.ts'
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

  it('keeps the first book of a card when it is upserted again', async () => {
    const { migrate, upsertCard, getCard } = await import('./db.ts');
    migrate();
    const base = {
      lemma: 'chien',
      lemma_display: 'le chien',
      pos: 'noun',
      status: 'reviewed',
    } as const;
    upsertCard({ uid: 'bbb222', ...base });
    expect(getCard('bbb222')?.book).toBeNull();
    upsertCard({ uid: 'bbb222', ...base, book: 'Albert et Folio' });
    expect(getCard('bbb222')?.book).toBe('Albert et Folio');
    upsertCard({ uid: 'bbb222', ...base, book: 'Another book' });
    upsertCard({ uid: 'bbb222', ...base });
    expect(getCard('bbb222')?.book).toBe('Albert et Folio');
  });

  it('stores media paths relative to the data directory and resolves them back', async () => {
    const { migrate, upsertCard, recordMedia, getMedia } = await import('./db.ts');
    const { resolveMediaPath } = await import('../lib/cache.ts');
    const { config } = await import('../lib/config.ts');
    migrate();
    upsertCard({
      uid: 'ccc333',
      lemma: 'pain',
      lemma_display: 'le pain',
      pos: 'noun',
      status: 'reviewed',
    });
    const abs = join(config.mediaDir, 'images', 'abc.jpg');
    recordMedia({ card_uid: 'ccc333', kind: 'image', hash: 'abc', path: abs, provider: 'flux' });
    const [row] = getMedia('ccc333');
    expect(row?.path).toBe(join('media', 'images', 'abc.jpg'));
    expect(resolveMediaPath(row?.path ?? '')).toBe(abs);
  });

  it('migration 005 rewrites absolute paths from another machine', async () => {
    const { migrate, upsertCard, getDb, getMedia } = await import('./db.ts');
    migrate();
    upsertCard({
      uid: 'ddd444',
      lemma: 'eau',
      lemma_display: "l'eau",
      pos: 'noun',
      status: 'reviewed',
    });
    const insert = getDb().prepare(
      "INSERT INTO media (card_uid, kind, hash, path, provider, created_at) VALUES ('ddd444', ?, 'h', ?, 'p', 0)",
    );
    insert.run('image', '/Users/admin/Projects/fr-cards/data/media/images/h.jpg');
    insert.run('word_audio', 'media/audio/words/h.mp3');
    getDb().exec(readFileSync(join(prevCwd, 'migrations', '005_media_relative_paths.sql'), 'utf8'));
    const byKind = Object.fromEntries(getMedia('ddd444').map((m) => [m.kind, m.path]));
    expect(byKind.image).toBe('media/images/h.jpg');
    expect(byKind.word_audio).toBe('media/audio/words/h.mp3');
  });
});
