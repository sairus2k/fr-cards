import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { ComprehensionGenerator, GeneratedQuestion } from '../adapters/comprehension/types.ts';

let tempDir: string;
let prevCwd: string;

beforeAll(() => {
  prevCwd = process.cwd();
  tempDir = mkdtempSync(join(tmpdir(), 'fr-cards-comprehension-test-'));
  cpSync(join(prevCwd, 'migrations'), join(tempDir, 'migrations'), { recursive: true });
  process.chdir(tempDir);
});

afterAll(() => {
  process.chdir(prevCwd);
  rmSync(tempDir, { recursive: true, force: true });
});

const TEXT =
  "Marie habite à Lyon. Elle travaille à la poste. Chaque matin, elle achète du pain. À midi, elle mange une salade. L'après-midi, elle va au parc. Le soir, elle dîne avec son frère.";
const QUOTES = [
  'Marie habite à Lyon.',
  'Elle travaille à la poste.',
  'Chaque matin, elle achète du pain.',
  'À midi, elle mange une salade.',
  "L'après-midi, elle va au parc.",
  'Le soir, elle dîne avec son frère.',
];

const question = (i: number, over: Partial<GeneratedQuestion> = {}): GeneratedQuestion => ({
  question: `Question ${i} ?`,
  options: ['a', 'b', 'c'],
  answer: 1,
  quote: QUOTES[i % QUOTES.length] as string,
  ...over,
});
const six = () => QUOTES.map((_, i) => question(i));

function fake(...batches: GeneratedQuestion[][]): ComprehensionGenerator & { calls: number[] } {
  const calls: number[] = [];
  return {
    id: 'fake',
    calls,
    async generate(req) {
      calls.push(req.count);
      const next = batches.shift();
      if (!next) throw new Error('no more');
      return next;
    },
  };
}

async function setup() {
  const db = await import('./db.ts');
  db.migrate();
  const lib = await import('./comprehension.ts');
  const h = db.getDb();
  for (const t of [
    'comprehension_questions',
    'comprehension_tests',
    'material_pages',
    'materials',
    'exercise_items',
    'exercise_sessions',
    'grammar_progress',
  ]) {
    h.prepare(`DELETE FROM ${t}`).run();
  }
  const material = (id: string, status = 'processed', text: string | null = TEXT) =>
    h
      .prepare(
        `INSERT INTO materials (id, kind, source, text, want_cards, want_test, want_grammar, status, created_at)
         VALUES (?, 'text', 'Édito A1 · Unité 4', ?, 0, 1, 0, ?, 1)`,
      )
      .run(id, text, status);
  return { ...lib, db: h, material };
}

beforeEach(async () => {
  await setup();
});

describe('comprehension tests', () => {
  it('builds 6 questions from the text and returns the same test on the next call', async () => {
    const t = await setup();
    t.material('m1');
    const gen = fake(six());
    const test = await t.startTest('m1', gen);
    expect(test).toMatchObject({ size: 6, status: 'active', answered: 0, correct: null });
    expect(test.questions).toHaveLength(6);
    expect(await t.startTest('m1', gen)).toEqual(test);
    expect(gen.calls).toEqual([6]);
  });

  it('keeps the answer and the quote out of the view until a question is answered', async () => {
    const t = await setup();
    t.material('m1');
    const test = await t.startTest('m1', fake(six()));
    expect(test.questions[0]).toMatchObject({
      given: null,
      answer: null,
      correct: null,
      quote: null,
    });
    const { correct, test: after } = t.answerCurrent(test.id, 1);
    expect(correct).toBe(true);
    expect(after.questions[0]).toMatchObject({
      given: 1,
      answer: 1,
      correct: true,
      quote: 'Marie habite à Lyon.',
    });
    expect(after.questions[1]?.quote).toBeNull();
  });

  it('drops questions whose quote is not in the text and asks again for the rest', async () => {
    const t = await setup();
    t.material('m1');
    const bad = question(0, { quote: 'Elle habite à Paris.' });
    const gen = fake([bad, ...six().slice(1)], [question(0)]);
    const test = await t.startTest('m1', gen);
    expect(test.questions).toHaveLength(6);
    expect(gen.calls).toEqual([6, 1]);
  });

  it('matches quotes ignoring case, spacing and typographic apostrophes', async () => {
    const t = await setup();
    t.material('m1');
    const loose = question(4, { quote: 'l’après-midi,   ELLE va au parc.' });
    const test = await t.startTest('m1', fake([...six().slice(0, 4), loose, six()[5] as never]));
    expect(test.questions).toHaveLength(6);
  });

  it('fails without storing a test when too few questions quote the text', async () => {
    const t = await setup();
    t.material('m1');
    const junk = [question(0, { quote: 'nope' })];
    await expect(t.startTest('m1', fake(junk, junk, junk))).rejects.toMatchObject({ status: 502 });
    expect(t.db.prepare('SELECT COUNT(*) AS n FROM comprehension_tests').get()).toEqual({ n: 0 });
  });

  it('reports a generator failure as an error and stores nothing', async () => {
    const t = await setup();
    t.material('m1');
    await expect(t.startTest('m1', fake())).rejects.toThrow('Test generation failed: no more');
    expect(t.db.prepare('SELECT COUNT(*) AS n FROM comprehension_tests').get()).toEqual({ n: 0 });
  });

  it('refuses a material that is unknown or not processed', async () => {
    const t = await setup();
    t.material('draft', 'draft', null);
    await expect(t.startTest('nope', fake())).rejects.toMatchObject({ status: 404 });
    await expect(t.startTest('draft', fake())).rejects.toMatchObject({ status: 409 });
  });

  it('finds the photo page of a quote', async () => {
    const t = await setup();
    t.db
      .prepare(
        `INSERT INTO materials (id, kind, source, text, want_cards, want_test, want_grammar, status, created_at)
         VALUES ('ph', 'photo', 's', ?, 0, 1, 0, 'processed', 1)`,
      )
      .run(TEXT);
    const insert = t.db.prepare(
      `INSERT INTO material_pages (material_id, n, path, status, text) VALUES ('ph', ?, 'p', 'recognized', ?)`,
    );
    insert.run(1, QUOTES.slice(0, 3).join(' '));
    insert.run(2, QUOTES.slice(3).join(' '));
    const test = await t.startTest('ph', fake(six()));
    for (let i = 0; i < 6; i++) t.answerCurrent(test.id, 0);
    expect(t.getTest(test.id).questions.map((q) => q.page)).toEqual([1, 1, 1, 2, 2, 2]);
  });

  it('scores the answers, stores the result per material and ends the test', async () => {
    const t = await setup();
    t.material('m1');
    const test = await t.startTest('m1', fake(six()));
    const results = [1, 0, 1, 1, 2, 1].map((c) => t.answerCurrent(test.id, c).correct);
    expect(results).toEqual([true, false, true, true, false, true]);
    const done = t.getTest(test.id);
    expect(done).toMatchObject({ status: 'done', answered: 6, correct: 4 });
    expect(done.questions.map((q) => [q.given, q.answer])[1]).toEqual([0, 1]);
    expect(() => t.answerCurrent(test.id, 1)).toThrow('already finished');
    const { getMaterial } = await import('./materials.ts');
    expect(getMaterial('m1').test).toEqual({ id: test.id, status: 'done', size: 6, correct: 4 });
  });

  it('rejects an option that does not exist without consuming the question', async () => {
    const t = await setup();
    t.material('m1');
    const test = await t.startTest('m1', fake(six()));
    expect(() => t.answerCurrent(test.id, 3)).toThrow('No such option');
    expect(t.getTest(test.id).answered).toBe(0);
  });

  it('does not change grammar progress', async () => {
    const t = await setup();
    t.material('m1');
    const test = await t.startTest('m1', fake(six()));
    for (let i = 0; i < 6; i++) t.answerCurrent(test.id, 1);
    for (const table of ['grammar_progress', 'exercise_sessions']) {
      expect(t.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get()).toEqual({ n: 0 });
    }
  });
});
