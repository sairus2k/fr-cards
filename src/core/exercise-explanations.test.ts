import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parseCauses } from '../adapters/exercises/explain.ts';
import type {
  ExerciseGenerator,
  ExplainedCause,
  MistakeExplainer,
} from '../adapters/exercises/types.ts';

let tempDir: string;
let prevCwd: string;

beforeAll(() => {
  prevCwd = process.cwd();
  tempDir = mkdtempSync(join(tmpdir(), 'fr-cards-explain-test-'));
  cpSync(join(prevCwd, 'migrations'), join(tempDir, 'migrations'), { recursive: true });
  process.chdir(tempDir);
});

afterAll(() => {
  process.chdir(prevCwd);
  rmSync(tempDir, { recursive: true, force: true });
});

const recorded = parseCauses(
  readFileSync(join(import.meta.dirname, '../adapters/exercises/fixtures/explanation.txt'), 'utf8'),
);

const generator: ExerciseGenerator = {
  id: 'fake',
  async generate() {
    return Array.from({ length: 6 }, (_, i) => ({
      sentence: `Nous ___ ${i + 1} enfants.`,
      translation: 'У нас дети.',
      answer: 'avons',
      words: ['enfant'],
    }));
  },
};

function explainer(batches: (ExplainedCause[] | Error)[]): MistakeExplainer & { calls: number } {
  const e = {
    id: 'fake',
    calls: 0,
    async explain() {
      const next = batches[e.calls++] ?? [];
      if (next instanceof Error) throw next;
      return next;
    },
  };
  return e;
}

/** Answers the six items of a fresh session; `right` are the item numbers answered correctly. */
async function playedSession(right: number[]) {
  const db = await import('./db.ts');
  db.migrate();
  const { seedGrammarCatalog } = await import('./grammar.ts');
  const { setGoal } = await import('./grammar-progress.ts');
  const { startSession, answerCurrent } = await import('./exercises.ts');
  seedGrammarCatalog();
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
  setGoal({ level: 'A1', exam: 'DELF A1', targetDate: '2027-06-30' });
  h.prepare(
    `INSERT INTO cards (uid, lemma, lemma_display, pos, status, created_at, updated_at)
     VALUES ('u1', 'enfant', 'enfant', 'noun', 'reviewed', 1, 1)`,
  ).run();
  const session = await startSession('present.base', generator);
  for (let n = 1; n <= 6; n++)
    answerCurrent(session.id, right.includes(n) ? 'avons' : n === 2 ? null : 'ont');
  return session.id;
}

describe('explainSession', () => {
  it('puts every wrong item into exactly one cause, as «Твой ответ» vs «Верно»', async () => {
    const id = await playedSession([4, 5, 6]);
    const { explainSession } = await import('./exercise-explanations.ts');
    const result = await explainSession(id, explainer([recorded]));
    expect(result.causes).toHaveLength(2);
    expect(result.causes.flatMap((c) => c.mistakes.map((m) => m.n)).sort()).toEqual([1, 2, 3]);
    expect(result.causes[0]).toMatchObject({
      title: expect.stringContaining('Avoir'),
      examples: expect.arrayContaining([expect.stringContaining("J'ai faim")]),
    });
    expect(result.causes[0]?.mistakes[0]).toEqual({
      n: 1,
      sentence: 'Nous ___ 1 enfants.',
      given: 'ont',
      expected: 'avons',
    });
    expect(result.causes[1]?.mistakes[0]).toMatchObject({ n: 2, given: null });
  });

  it('retries when a cause set misses or repeats a mistake, then gives up with an error', async () => {
    const id = await playedSession([4, 5, 6]);
    const { explainSession } = await import('./exercise-explanations.ts');
    const missing = [{ ...recorded[0], items: [1] }, recorded[1]] as ExplainedCause[];
    const repeated = [{ ...recorded[0], items: [1, 3, 2] }, recorded[1]] as ExplainedCause[];
    const bad = explainer([missing, repeated]);
    await expect(explainSession(id, bad)).rejects.toThrow('Не удалось разобрать');
    expect(bad.calls).toBe(2);

    const retried = explainer([missing, recorded]);
    expect((await explainSession(id, retried)).causes).toHaveLength(2);
    expect(retried.calls).toBe(2);
  });

  it('reports a failing explainer as an error and stores nothing, then serves the stored result', async () => {
    const id = await playedSession([4, 5, 6]);
    const { explainSession } = await import('./exercise-explanations.ts');
    await expect(explainSession(id, explainer([new Error('boom')]))).rejects.toThrow('boom');
    const ok = explainer([recorded]);
    await explainSession(id, ok);
    const again = explainer([]);
    expect((await explainSession(id, again)).causes).toHaveLength(2);
    expect(again.calls).toBe(0);
  });

  it('has no causes and makes no call when nothing was wrong', async () => {
    const id = await playedSession([1, 2, 3, 4, 5, 6]);
    const { explainSession } = await import('./exercise-explanations.ts');
    const e = explainer([]);
    expect(await explainSession(id, e)).toEqual({ causes: [] });
    expect(e.calls).toBe(0);
  });
});
