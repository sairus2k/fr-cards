import { cpSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

let tempDir: string;
let prevCwd: string;

beforeAll(() => {
  prevCwd = process.cwd();
  tempDir = realpathSync(mkdtempSync(join(tmpdir(), 'fr-cards-words-')));
  cpSync(join(prevCwd, 'migrations'), join(tempDir, 'migrations'), { recursive: true });
  process.chdir(tempDir);
});

afterAll(() => {
  process.chdir(prevCwd);
  rmSync(tempDir, { recursive: true, force: true });
});

async function load() {
  const db = await import('./db.ts');
  db.migrate();
  db.getDb().exec('DELETE FROM cards;');
  return { db, words: await import('./words.ts') };
}

describe('listWords', () => {
  let ctx: Awaited<ReturnType<typeof load>>;
  beforeEach(async () => {
    ctx = await load();
  });

  it('lists every card in French dictionary order, whatever its status', () => {
    const { db, words } = ctx;
    db.upsertCard({
      uid: 'z',
      lemma: 'zéro',
      lemma_display: 'zéro',
      pos: 'noun',
      status: 'pushed',
    });
    db.upsertCard({
      uid: 'e',
      lemma: 'école',
      lemma_display: "l'école",
      pos: 'noun',
      gender: 'f',
      translation: 'школа',
      status: 'pending',
    });
    db.upsertCard({
      uid: 'd',
      lemma: 'dire',
      lemma_display: 'dire',
      pos: 'verb',
      status: 'enriched',
    });
    db.upsertCard({
      uid: 'f',
      lemma: 'faire',
      lemma_display: 'faire',
      pos: 'verb',
      status: 'pushed',
    });

    const list = words.listWords();
    expect(list.map((w) => w.lemma)).toEqual(['dire', 'école', 'faire', 'zéro']);
    expect(list[1]).toEqual({
      uid: 'e',
      lemma: 'école',
      lemma_display: "l'école",
      pos: 'noun',
      gender: 'f',
      translation: 'школа',
      status: 'pending',
    });
  });

  it('is empty without cards', () => {
    expect(ctx.words.listWords()).toEqual([]);
  });
});

describe('getWord', () => {
  let ctx: Awaited<ReturnType<typeof load>>;
  beforeEach(async () => {
    ctx = await load();
  });

  it('returns the card with its example, book, sources and media kinds', () => {
    const { db, words } = ctx;
    db.upsertCard({
      uid: 'v',
      lemma: 'voiture',
      lemma_display: 'la voiture',
      pos: 'noun',
      gender: 'f',
      sentence: 'Son père gare la voiture.',
      translation: 'машина',
      book: 'Rémi',
      status: 'pushed',
    });
    db.addSource('v', 'Rémi, ch. 1');
    db.addSource('v', 'Rémi, ch. 2');
    db.recordMedia({
      card_uid: 'v',
      kind: 'image',
      hash: 'h',
      path: join(tempDir, 'data/media/images/h.jpg'),
      provider: 'fake',
    });

    expect(words.getWord('v')).toEqual({
      uid: 'v',
      lemma: 'voiture',
      lemma_display: 'la voiture',
      pos: 'noun',
      gender: 'f',
      translation: 'машина',
      status: 'pushed',
      sentence: 'Son père gare la voiture.',
      book: 'Rémi',
      sources: ['Rémi, ch. 1', 'Rémi, ch. 2'],
      media: ['image'],
    });
  });

  it('gives a card without sources an empty list', () => {
    const { db, words } = ctx;
    db.upsertCard({
      uid: 'a',
      lemma: 'âge',
      lemma_display: "l'âge",
      pos: 'noun',
      status: 'pushed',
    });
    expect(words.getWord('a')).toMatchObject({ sources: [], media: [], book: null });
  });

  it('returns undefined for an unknown uid', () => {
    expect(ctx.words.getWord('nope')).toBeUndefined();
  });
});
