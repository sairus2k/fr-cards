import { ulid } from 'ulid';
import type { ComprehensionGenerator, GeneratedQuestion } from '../adapters/comprehension/types.ts';
import { getDb } from './db.ts';
import { getMaterial } from './materials.ts';

export const TEST_SIZE = 6;
const MAX_GENERATION_ATTEMPTS = 3;

/** An error the caller can show to the user as is; status is the HTTP status it maps to. */
export class ComprehensionError extends Error {
  readonly status: 404 | 409 | 422 | 502;

  constructor(message: string, status: 404 | 409 | 422 | 502) {
    super(message);
    this.status = status;
  }
}

export interface QuestionView {
  n: number;
  question: string;
  options: string[];
  /** The fields below are null until the question is answered, so the page never carries the answer early. */
  given: number | null;
  answer: number | null;
  correct: boolean | null;
  /** The passage of the text the question is about. */
  quote: string | null;
  /** The photo page of the passage, when it lies on one page. */
  page: number | null;
}

export interface TestView {
  id: string;
  material_id: string;
  size: number;
  status: 'active' | 'done';
  answered: number;
  /** Set once the test is done. */
  correct: number | null;
  questions: QuestionView[];
}

export interface AnswerResult {
  correct: boolean;
  test: TestView;
}

interface TestRow {
  id: string;
  material_id: string;
  size: number;
  status: 'active' | 'done';
  correct: number | null;
}

interface QuestionRow {
  n: number;
  question: string;
  options: string;
  answer: number;
  quote: string;
  page: number | null;
  given: number | null;
  correct: number | null;
}

function testRow(id: string): TestRow {
  const row = getDb().prepare('SELECT * FROM comprehension_tests WHERE id = ?').get(id) as
    | TestRow
    | undefined;
  if (!row) throw new ComprehensionError('No such test', 404);
  return row;
}

function view(row: TestRow): TestView {
  const rows = getDb()
    .prepare('SELECT * FROM comprehension_questions WHERE test_id = ? ORDER BY n')
    .all(row.id) as QuestionRow[];
  const questions = rows.map((q): QuestionView => {
    const answered = q.correct !== null;
    return {
      n: q.n,
      question: q.question,
      options: JSON.parse(q.options) as string[],
      given: q.given,
      answer: answered ? q.answer : null,
      correct: answered ? q.correct === 1 : null,
      quote: answered ? q.quote : null,
      page: answered ? q.page : null,
    };
  });
  return {
    id: row.id,
    material_id: row.material_id,
    size: row.size,
    status: row.status,
    answered: questions.filter((q) => q.correct !== null).length,
    correct: row.correct,
    questions,
  };
}

export function getTest(id: string): TestView {
  return view(testRow(id));
}

/** Matching ignores case, whitespace runs and typographic apostrophes, which models tend to change. */
const squash = (s: string) =>
  s.normalize('NFC').replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim().toLocaleLowerCase('fr');

/**
 * The test of a material: built on the first call and returned as it is afterwards, so a reload
 * does not pay for a second generation. Questions whose quote is not in the text are dropped,
 * since a quote that is not there cannot show where the answer is.
 */
export async function startTest(
  materialId: string,
  generator: ComprehensionGenerator,
): Promise<TestView> {
  const existing = getDb()
    .prepare('SELECT * FROM comprehension_tests WHERE material_id = ?')
    .get(materialId) as TestRow | undefined;
  if (existing) return view(existing);

  let material: ReturnType<typeof getMaterial>;
  try {
    material = getMaterial(materialId);
  } catch {
    throw new ComprehensionError('Material not found', 404);
  }
  if (material.status !== 'processed' || !material.text) {
    throw new ComprehensionError('The material has no text yet', 409);
  }
  const text = squash(material.text);
  const pages = material.pages.map((p) => ({ n: p.n, text: squash(p.text ?? '') }));

  const kept: (GeneratedQuestion & { page: number | null })[] = [];
  for (let attempt = 0; attempt < MAX_GENERATION_ATTEMPTS && kept.length < TEST_SIZE; attempt++) {
    let generated: GeneratedQuestion[];
    try {
      generated = await generator.generate({
        text: material.text,
        count: TEST_SIZE - kept.length,
      });
    } catch (err) {
      throw new ComprehensionError(`Test generation failed: ${(err as Error).message}`, 502);
    }
    for (const q of generated) {
      const quote = squash(q.quote);
      if (kept.length === TEST_SIZE || !text.includes(quote)) continue;
      if (kept.some((k) => squash(k.question) === squash(q.question))) continue;
      kept.push({ ...q, page: pages.find((p) => p.text.includes(quote))?.n ?? null });
    }
  }
  if (kept.length < TEST_SIZE) {
    throw new ComprehensionError(
      `Test generation failed: only ${kept.length} of ${TEST_SIZE} questions quote the text`,
      502,
    );
  }

  // Another request may have finished generating while this one waited for the model.
  const raced = getDb()
    .prepare('SELECT * FROM comprehension_tests WHERE material_id = ?')
    .get(materialId) as TestRow | undefined;
  if (raced) return view(raced);

  const id = ulid();
  getDb().transaction(() => {
    getDb()
      .prepare(
        `INSERT INTO comprehension_tests (id, material_id, size, status, created_at)
         VALUES (?, ?, ?, 'active', ?)`,
      )
      .run(id, materialId, TEST_SIZE, Date.now());
    const insert = getDb().prepare(
      `INSERT INTO comprehension_questions (test_id, n, question, options, answer, quote, page)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    );
    kept.forEach((q, i) => {
      insert.run(id, i + 1, q.question, JSON.stringify(q.options), q.answer, q.quote, q.page);
    });
  })();
  return getTest(id);
}

/** Answers the first unanswered question; the last answer stores the score on the test. */
export function answerCurrent(testId: string, choice: number): AnswerResult {
  const row = testRow(testId);
  if (row.status !== 'active') throw new ComprehensionError('The test is already finished', 409);
  const db = getDb();
  const current = db
    .prepare(
      'SELECT * FROM comprehension_questions WHERE test_id = ? AND correct IS NULL ORDER BY n LIMIT 1',
    )
    .get(testId) as QuestionRow;
  const options = JSON.parse(current.options) as string[];
  if (!Number.isInteger(choice) || choice < 0 || choice >= options.length) {
    throw new ComprehensionError('No such option', 422);
  }
  const correct = choice === current.answer;
  db.transaction(() => {
    db.prepare(
      'UPDATE comprehension_questions SET given = ?, correct = ? WHERE test_id = ? AND n = ?',
    ).run(choice, +correct, testId, current.n);
    const { left } = db
      .prepare(
        'SELECT COUNT(*) AS left FROM comprehension_questions WHERE test_id = ? AND correct IS NULL',
      )
      .get(testId) as { left: number };
    if (left === 0) {
      const { right } = db
        .prepare(
          'SELECT COUNT(*) AS right FROM comprehension_questions WHERE test_id = ? AND correct = 1',
        )
        .get(testId) as { right: number };
      db.prepare("UPDATE comprehension_tests SET status = 'done', correct = ? WHERE id = ?").run(
        right,
        testId,
      );
    }
  })();
  return { correct, test: getTest(testId) };
}
