import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { ExerciseGenerator, GeneratedItem } from '../adapters/exercises/types.ts';

let tempDir: string;
let prevCwd: string;

beforeAll(() => {
  prevCwd = process.cwd();
  tempDir = mkdtempSync(join(tmpdir(), 'fr-cards-exercises-test-'));
  cpSync(join(prevCwd, 'migrations'), join(tempDir, 'migrations'), { recursive: true });
  process.chdir(tempDir);
});

afterAll(() => {
  process.chdir(prevCwd);
  rmSync(tempDir, { recursive: true, force: true });
});

const ASPECT = 'present.base';

async function setup() {
  const db = await import('./db.ts');
  db.migrate();
  const grammar = await import('./grammar.ts');
  const progress = await import('./grammar-progress.ts');
  const exercises = await import('./exercises.ts');
  grammar.seedGrammarCatalog();
  const h = db.getDb();
  for (const t of [
    'exercise_items',
    'exercise_sessions',
    'grammar_progress',
    'grammar_goal',
    'cards',
  ]) {
    h.prepare(`DELETE FROM ${t}`).run();
  }
  progress.setGoal({ level: 'A1', exam: 'DELF A1', targetDate: '2027-06-30' });
  const now = Date.now();
  for (const [lemma, status] of [
    ['enfant', 'reviewed'],
    ['chat', 'pushed'],
    ['maison', 'pending'],
  ]) {
    h.prepare(
      `INSERT INTO cards (uid, lemma, lemma_display, pos, translation, status, created_at, updated_at)
       VALUES (?, ?, ?, 'noun', 'x', ?, ?, ?)`,
    ).run(`uid-${lemma}`, lemma, lemma, status, now, now);
  }
  return { ...db, ...progress, ...exercises };
}

let counter = 0;
/** Items on fresh sentences, so each call is new material for the dedupe. */
function items(count: number, over: Partial<GeneratedItem> = {}): GeneratedItem[] {
  return Array.from({ length: count }, () => ({
    sentence: `Nous ___ ${++counter} enfants.`,
    translation: 'У нас дети.',
    answer: 'avons',
    hint: null,
    words: ['enfant'],
    ...over,
  }));
}

function generator(batches: (GeneratedItem[] | Error)[]): ExerciseGenerator & { calls: number } {
  const g = {
    id: 'fake',
    calls: 0,
    async generate() {
      const next = batches[g.calls++] ?? [];
      if (next instanceof Error) throw next;
      return next;
    },
  };
  return g;
}

describe('checkAnswer', () => {
  it('ignores case and surrounding spaces but not accents', async () => {
    const { checkAnswer } = await setup();
    expect(checkAnswer('avons', '  AVONS ')).toBe(true);
    expect(checkAnswer('Été', 'été')).toBe(true);
    expect(checkAnswer('où', 'ou')).toBe(false);
    expect(checkAnswer('été', 'ete')).toBe(false);
    expect(checkAnswer('sont', 'son t')).toBe(false);
  });
});

describe('pass threshold', () => {
  it('passes at the named share of correct answers', async () => {
    const { PASS_THRESHOLD, SESSION_SIZE, passes } = await setup();
    expect(SESSION_SIZE).toBe(6);
    expect(PASS_THRESHOLD).toBe(0.8);
    expect(passes(6, 6)).toBe(true);
    expect(passes(5, 6)).toBe(true);
    expect(passes(4, 6)).toBe(false);
  });
});

describe('sessions', () => {
  beforeEach(async () => {
    await setup();
  });

  it('starts at level 1 with a fixed number of items and shows progress', async () => {
    const { startSession, answerCurrent, getAspectStates } = await setup();
    const s = await startSession(ASPECT, generator([items(6)]));
    expect(s.size).toBe(6);
    expect(s.level).toBe(1);
    expect(s.answered).toBe(0);
    expect(s.current).toMatchObject({ n: 1, translation: 'У нас дети.', words: ['enfant'] });
    expect(s.current).not.toHaveProperty('answer');
    expect(getAspectStates().get(ASPECT)).toEqual({ kind: 'in_progress', level: 1 });
    const r = answerCurrent(s.id, 'avons');
    expect(r.session.answered).toBe(1);
    expect(r.session.current?.n).toBe(2);
  });

  it('returns the unfinished session instead of generating again', async () => {
    const { startSession } = await setup();
    const g = generator([items(6)]);
    const a = await startSession(ASPECT, g);
    const b = await startSession(ASPECT, g);
    expect(b.id).toBe(a.id);
    expect(g.calls).toBe(1);
  });

  it('never serves the same sentence twice, across sessions and within a batch', async () => {
    const { startSession, answerCurrent } = await setup();
    const first = items(6);
    const [old0, old1] = first as [GeneratedItem, GeneratedItem];
    const a = await startSession(ASPECT, generator([first]));
    for (let i = 0; i < 6; i++) answerCurrent(a.id, 'avons');

    // Level 2 now; the model repeats two old sentences and one twice in the same batch.
    const fresh = items(6);
    const [f0, f1, f2] = fresh as [GeneratedItem, GeneratedItem, GeneratedItem];
    const g = generator([[old0, old1, f0, f0, f1, f2], fresh.slice(3)]);
    const b = await startSession(ASPECT, g);
    expect(b.level).toBe(2);
    expect(g.calls).toBe(2);
    const { getDb } = await import('./db.ts');
    const keys = getDb().prepare('SELECT key FROM exercise_items').all() as { key: string }[];
    expect(new Set(keys.map((k) => k.key)).size).toBe(12);
  });

  it('keeps only items that use a word of the deck and name those words', async () => {
    const { startSession } = await setup();
    const mixed = [
      ...items(5, { words: ['Enfant', 'chat'] }),
      ...items(1, { words: ['maison'] }), // pending card: not in the deck
      ...items(1, { words: ['chien'] }),
      ...items(1, { words: ['enfant'] }),
    ];
    const s = await startSession(ASPECT, generator([mixed]));
    expect(s.size).toBe(6);
    expect(s.current?.words).toEqual(['enfant', 'chat']);
  });

  it('shows an error and creates no session when generation fails or falls short', async () => {
    const { startSession, getDb } = await setup();
    await expect(startSession(ASPECT, generator([new Error('boom')]))).rejects.toThrow(
      'Не удалось составить задания: boom',
    );
    await expect(startSession(ASPECT, generator([items(2), [], []]))).rejects.toThrow(
      'достаточно новых заданий',
    );
    await expect(
      startSession(ASPECT, generator([items(3, { sentence: 'sans trou' })])),
    ).rejects.toThrow();
    expect(
      (getDb().prepare('SELECT count(*) AS n FROM exercise_sessions').get() as { n: number }).n,
    ).toBe(0);
    expect(
      (getDb().prepare('SELECT count(*) AS n FROM grammar_progress').get() as { n: number }).n,
    ).toBe(0);
  });

  it('refuses a locked aspect and an empty deck', async () => {
    const { startSession, getDb } = await setup();
    await expect(startSession('pc.base', generator([items(6)]))).rejects.toThrow('not available');
    await expect(startSession('nope', generator([]))).rejects.toThrow('Unknown aspect');
    getDb().prepare('DELETE FROM cards').run();
    await expect(startSession(ASPECT, generator([items(6)]))).rejects.toThrow('В колоде нет слов');
  });

  it('records «Не знаю» as wrong and moves on', async () => {
    const { startSession, answerCurrent } = await setup();
    const s = await startSession(ASPECT, generator([items(6)]));
    const r = answerCurrent(s.id, null);
    expect(r).toMatchObject({ correct: false, expected: 'avons' });
    expect(r.session.current?.n).toBe(2);
  });

  it('advances a level on a pass, keeps it on a fail, and closes the aspect after level 3', async () => {
    const { startSession, answerCurrent, getAspectStates } = await setup();
    const play = async (right: number) => {
      const s = await startSession(ASPECT, generator([items(6)]));
      let last = answerCurrent(s.id, right > 0 ? 'avons' : null);
      for (let i = 1; i < 6; i++) last = answerCurrent(s.id, i < right ? 'avons' : null);
      return last.session;
    };

    const failed = await play(4);
    expect(failed.status).toBe('failed');
    expect(failed.result).toEqual({ correct: 4, passed: false, aspect_level: 1 });
    expect(getAspectStates().get(ASPECT)).toEqual({ kind: 'in_progress', level: 1 });

    const l1 = await play(5);
    expect(l1.result).toEqual({ correct: 5, passed: true, aspect_level: 2 });
    expect((await play(6)).result?.aspect_level).toBe(3);
    const l3 = await play(6);
    expect(l3.level).toBe(3);
    expect(l3.result).toEqual({ correct: 6, passed: true, aspect_level: 'closed' });
    expect(getAspectStates().get(ASPECT)).toEqual({ kind: 'closed' });
  });

  it('refuses answers once the session is over', async () => {
    const { startSession, answerCurrent } = await setup();
    const s = await startSession(ASPECT, generator([items(6)]));
    for (let i = 0; i < 6; i++) answerCurrent(s.id, 'avons');
    expect(() => answerCurrent(s.id, 'avons')).toThrow('already over');
  });
});

describe('rechecks', () => {
  const DAY = 24 * 60 * 60 * 1000;
  const t0 = new Date('2027-01-01T00:00:00Z');
  const later = (days: number) => new Date(t0.getTime() + days * DAY);

  async function closed() {
    const h = await setup();
    h.closeAspect(ASPECT, t0);
    return h;
  }

  async function play(
    h: Awaited<ReturnType<typeof setup>>,
    now: Date,
    right: number,
  ): Promise<ReturnType<typeof h.getSession>> {
    const s = await h.startSession(ASPECT, generator([items(6)]), now);
    let last = s;
    for (let i = 0; i < 6; i++)
      last = h.answerCurrent(s.id, i < right ? 'avons' : 'x', now).session;
    return last;
  }

  it('is due after the named delay and not before', async () => {
    const { RECHECK_DELAY_MS, dueRechecks } = await import('./grammar-recheck.ts');
    await closed();
    expect(RECHECK_DELAY_MS).toBe(7 * DAY);
    expect(dueRechecks(later(6.9))).toEqual([]);
    expect(dueRechecks(later(7))).toEqual([
      { aspect_id: ASPECT, closed_at: t0.getTime(), due_at: later(7).getTime() },
    ]);
  });

  it('refuses a closed aspect before its recheck is due', async () => {
    const h = await closed();
    await expect(h.startSession(ASPECT, generator([items(6)]), later(3))).rejects.toThrow(
      'not available (closed)',
    );
  });

  it('runs on new sentences at the top level and leaves the aspect closed meanwhile', async () => {
    const h = await closed();
    const s = await h.startSession(ASPECT, generator([items(6)]), later(8));
    expect(s).toMatchObject({ recheck: true, level: 3 });
    expect(h.getAspectStates().get(ASPECT)).toEqual({ kind: 'closed' });
  });

  it('schedules the next recheck later than the last one after a pass', async () => {
    const h = await closed();
    const { dueRechecks, recheckDueAt } = await import('./grammar-recheck.ts');
    const now = later(8);
    const done = await play(h, now, 6);
    expect(done.result).toMatchObject({ passed: true, aspect_level: 'closed' });
    expect(dueRechecks(later(20))).toEqual([]);
    const second = recheckDueAt(t0.getTime(), 1, now.getTime());
    expect(second - now.getTime()).toBeGreaterThan(7 * DAY);
    expect(dueRechecks(new Date(second))).toHaveLength(1);
  });

  it('reopens the aspect at the top level after a failed recheck', async () => {
    const h = await closed();
    const done = await play(h, later(8), 2);
    expect(done.result).toMatchObject({ passed: false, aspect_level: 3 });
    expect(h.getAspectStates().get(ASPECT)).toEqual({ kind: 'in_progress', level: 3 });
    const { dueRechecks } = await import('./grammar-recheck.ts');
    expect(dueRechecks(later(400))).toEqual([]);
    // One passing session at level 3 closes it again, with a fresh schedule.
    const again = await play(h, later(9), 6);
    expect(again).toMatchObject({ recheck: false, result: { aspect_level: 'closed' } });
  });
});
