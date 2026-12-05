import { cpSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { HintWriter } from '../adapters/hints/types.ts';
import type { LapseSource } from './hard-word.ts';

let tempDir: string;
let prevCwd: string;

beforeAll(() => {
  prevCwd = process.cwd();
  tempDir = realpathSync(mkdtempSync(join(tmpdir(), 'fr-cards-hard-word-')));
  cpSync(join(prevCwd, 'migrations'), join(tempDir, 'migrations'), { recursive: true });
  process.chdir(tempDir);
});

afterAll(() => {
  process.chdir(prevCwd);
  rmSync(tempDir, { recursive: true, force: true });
});

const DAY = 24 * 60 * 60 * 1000;

// Two Anki cards per note (Recognition, Listening): lapses add up per note.
function fakeAnki(lapses: Record<number, number[]>, opts: { down?: boolean } = {}) {
  const fields: { id: number; fields: Record<string, string> }[] = [];
  let templates = 0;
  const anki: LapseSource = {
    async sync() {
      return null;
    },
    async findCards() {
      if (opts.down) throw new Error('unreachable');
      return Object.keys(lapses).flatMap((n) => lapses[+n]?.map((_, i) => +n * 10 + i) ?? []);
    },
    async cardsInfo(ids) {
      return ids.map((cardId) => {
        const note = Math.floor(cardId / 10);
        return { cardId, note, lapses: lapses[note]?.[cardId % 10] ?? 0 };
      });
    },
    async updateNoteFields(id, f) {
      if (opts.down) throw new Error('unreachable');
      fields.push({ id, fields: f });
      return null;
    },
    async updateModelTemplates() {
      templates++;
      return null;
    },
  };
  return { anki, fields, templates: () => templates };
}

const writer = (calls: string[] = []): HintWriter => ({
  id: 'fake',
  async write(req) {
    calls.push(req.lemma_display);
    return `Подсказка про ${req.lemma_display} <b>&`;
  },
});

async function seed() {
  const db = await import('./db.ts');
  db.migrate();
  const d = db.getDb();
  d.exec('DELETE FROM hard_words; DELETE FROM cards;');
  for (const [uid, lemma, note, notes] of [
    ['a', 'bibliothèque', 1, 'f.'],
    ['b', 'librairie', 2, null],
    ['c', 'chat', 3, null],
  ] as const) {
    db.upsertCard({ uid, lemma, lemma_display: lemma, pos: 'noun', notes, status: 'pushed' });
    db.setAnkiNoteId(uid, note);
  }
  return d;
}

beforeEach(async () => {
  await seed();
});

describe('refreshHardWord', () => {
  it('picks the note with the most lapses summed over its cards, writes a hint and pushes it', async () => {
    const { refreshHardWord, latestHardWord } = await import('./hard-word.ts');
    const { getCard } = await import('./db.ts');
    const { anki, fields, templates } = fakeAnki({ 1: [2, 4], 2: [5, 0], 3: [0, 0] });
    await refreshHardWord(anki, writer(), 1000);

    expect(latestHardWord()).toMatchObject({
      uid: 'a',
      lemma_display: 'bibliothèque',
      lapses: 6,
      pushed: true,
    });
    expect(getCard('a')?.notes).toBe('f.\nПодсказка про bibliothèque <b>&');
    expect(templates()).toBe(1);
    expect(fields).toEqual([
      { id: 1, fields: { Notes: 'f.<br>Подсказка про bibliothèque &lt;b&gt;&amp;' } },
    ]);
  });

  it('does nothing inside the week, then skips the word that already has a hint', async () => {
    const { refreshHardWord, latestHardWord } = await import('./hard-word.ts');
    const calls: string[] = [];
    const { anki } = fakeAnki({ 1: [6], 2: [3] });
    await refreshHardWord(anki, writer(calls), 1000);
    await refreshHardWord(anki, writer(calls), 1000 + 6 * DAY);
    expect(calls).toEqual(['bibliothèque']);
    await refreshHardWord(anki, writer(calls), 1000 + 7 * DAY);
    expect(calls).toEqual(['bibliothèque', 'librairie']);
    expect(latestHardWord()?.uid).toBe('b');
  });

  it('picks nothing when no card has lapsed', async () => {
    const { refreshHardWord, latestHardWord } = await import('./hard-word.ts');
    await refreshHardWord(fakeAnki({ 1: [0] }).anki, writer(), 1000);
    expect(latestHardWord()).toBeNull();
  });

  it('keeps the last word when Anki is unreachable, and does not throw', async () => {
    const { refreshHardWord, latestHardWord } = await import('./hard-word.ts');
    await refreshHardWord(fakeAnki({ 1: [6] }).anki, writer(), 1000);
    await expect(
      refreshHardWord(fakeAnki({ 2: [9] }, { down: true }).anki, writer(), 1000 + 8 * DAY),
    ).resolves.toBeUndefined();
    expect(latestHardWord()?.uid).toBe('a');
  });

  it('saves the hint when the push fails and pushes it on the next run', async () => {
    const { refreshHardWord, latestHardWord } = await import('./hard-word.ts');
    const down = fakeAnki({ 1: [6] });
    down.anki.updateNoteFields = async () => {
      throw new Error('unreachable');
    };
    await refreshHardWord(down.anki, writer(), 1000);
    expect(latestHardWord()).toMatchObject({ uid: 'a', pushed: false });

    const up = fakeAnki({ 1: [6] });
    await refreshHardWord(up.anki, writer(), 2000);
    expect(latestHardWord()?.pushed).toBe(true);
    expect(up.fields).toHaveLength(1);
  });

  it('writes nothing when the hint writer fails', async () => {
    const { refreshHardWord, latestHardWord } = await import('./hard-word.ts');
    const failing: HintWriter = {
      id: 'fake',
      async write() {
        throw new Error('llm down');
      },
    };
    await refreshHardWord(fakeAnki({ 1: [6] }).anki, failing, 1000);
    expect(latestHardWord()).toBeNull();
  });
});
