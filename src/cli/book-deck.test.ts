import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../adapters/anki/connect.ts', () => ({
  anki: {
    ping: vi.fn(async () => 6),
    createDeck: vi.fn(async () => 1),
    canAddNotes: vi.fn(async (notes: unknown[]) => notes.map(() => true)),
    addNotes: vi.fn(async (notes: unknown[]) => notes.map((_, i) => 1000 + i)),
    updateNoteFields: vi.fn(async () => null),
    findCards: vi.fn(async () => [11, 12]),
    changeDeck: vi.fn(async () => null),
    sync: vi.fn(async () => null),
  },
}));

let tempDir: string;
let prevCwd: string;

beforeAll(() => {
  prevCwd = process.cwd();
  tempDir = mkdtempSync(join(tmpdir(), 'fr-cards-book-deck-test-'));
  // config resolves data/ and migrations/ against cwd at import time.
  cpSync(join(prevCwd, 'migrations'), join(tempDir, 'migrations'), { recursive: true });
  process.chdir(tempDir);
});

afterAll(() => {
  process.chdir(prevCwd);
  rmSync(tempDir, { recursive: true, force: true });
});

beforeEach(() => {
  vi.clearAllMocks();
});

async function load() {
  const db = await import('../core/db.ts');
  const { config } = await import('../lib/config.ts');
  const { anki } = await import('../adapters/anki/connect.ts');
  const push = await import('./push.ts');
  const { updateCommand } = await import('./update.ts');
  db.migrate();
  return { db, config, anki, ...push, updateCommand };
}

describe('per-book decks', () => {
  it('deckFor nests a book under ANKI_DECK and falls back to ANKI_DECK', async () => {
    const { deckFor, config } = await load();
    expect(deckFor('Albert et Folio')).toBe(`${config.ankiDeck}::Albert et Folio`);
    expect(deckFor(null)).toBe(config.ankiDeck);
  });

  it('push creates the book deck and sends each note to its deck', async () => {
    const { db, config, anki, pushCommand } = await load();
    const card = { pos: 'noun', status: 'reviewed' } as const;
    db.upsertCard({
      uid: 'p1',
      lemma: 'chien',
      lemma_display: 'le chien',
      book: 'Albert',
      ...card,
    });
    db.upsertCard({ uid: 'p2', lemma: 'chat', lemma_display: 'le chat', ...card });

    await pushCommand({ noSync: true });

    const decks = vi.mocked(anki.createDeck).mock.calls.map(([d]) => d);
    expect(decks.sort()).toEqual([config.ankiDeck, `${config.ankiDeck}::Albert`].sort());
    const [notes] = vi.mocked(anki.addNotes).mock.calls[0]!;
    expect(Object.fromEntries(notes.map((n) => [n.fields.UID, n.deckName]))).toEqual({
      p1: `${config.ankiDeck}::Albert`,
      p2: config.ankiDeck,
    });
  });

  it('push and update leave a source merged from another book off the card', async () => {
    const { db, anki, pushCommand, updateCommand } = await load();
    db.upsertCard({
      uid: 's1',
      lemma: 'porte',
      lemma_display: 'la porte',
      pos: 'noun',
      book: 'Albert',
      status: 'reviewed',
    });
    db.addSource('s1', 'Albert, ch. 1');
    db.addSource('s1', 'Rémi, ch. 2', false);

    await pushCommand({ noSync: true });
    const [notes] = vi.mocked(anki.addNotes).mock.calls[0]!;
    expect(notes.find((n) => n.fields.UID === 's1')?.fields.Source).toBe('Albert, ch. 1');

    db.setAnkiNoteId('s1', 777);
    await updateCommand('s1');
    expect(vi.mocked(anki.updateNoteFields).mock.calls[0]![1].Source).toBe('Albert, ch. 1');
  });

  it('update moves the cards of a pushed note to its book deck', async () => {
    const { db, config, anki, updateCommand } = await load();
    db.upsertCard({
      uid: 'u1',
      lemma: 'loup',
      lemma_display: 'le loup',
      pos: 'noun',
      book: 'Rémi',
      status: 'pushed',
    });
    db.setAnkiNoteId('u1', 555);

    await updateCommand('u1');

    expect(anki.findCards).toHaveBeenCalledWith('nid:555');
    expect(anki.changeDeck).toHaveBeenCalledWith([11, 12], `${config.ankiDeck}::Rémi`);
    expect(anki.sync).toHaveBeenCalledTimes(1);
  });

  it('update <uid> still succeeds when the sync after it fails', async () => {
    const { db, anki, updateCommand } = await load();
    db.upsertCard({
      uid: 'u2',
      lemma: 'renard',
      lemma_display: 'le renard',
      pos: 'noun',
      status: 'pushed',
    });
    db.setAnkiNoteId('u2', 556);
    vi.mocked(anki.sync).mockRejectedValueOnce(new Error('AnkiWeb unreachable'));

    await expect(updateCommand('u2')).resolves.toBeUndefined();
    expect(anki.updateNoteFields).toHaveBeenCalledTimes(1);
    expect(anki.sync).toHaveBeenCalledTimes(1);
  });

  it('update <uid> does not sync when the card has no note to update', async () => {
    const { db, anki, updateCommand } = await load();
    db.upsertCard({
      uid: 'u3',
      lemma: 'ours',
      lemma_display: "l'ours",
      pos: 'noun',
      status: 'reviewed',
    });

    await updateCommand('u3');
    expect(anki.sync).not.toHaveBeenCalled();
  });
});
