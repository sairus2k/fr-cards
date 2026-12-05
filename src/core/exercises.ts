import { ulid } from 'ulid';
import type { ExerciseGenerator, GeneratedItem } from '../adapters/exercises/types.ts';
import { getDb } from './db.ts';
import { listAspectsInDependencyOrder } from './grammar.ts';
import {
  ASPECT_LEVELS,
  closeAspect,
  requireStartable,
  setAspectLevel,
} from './grammar-progress.ts';
import { isRecheckDue } from './grammar-recheck.ts';

export const SESSION_SIZE = 6;
/** Share of correct answers that passes a level; 0.8 means 5 of 6. */
export const PASS_THRESHOLD = 0.8;
const DECK_WORDS_PER_REQUEST = 8;
const AVOID_LIMIT = 30;
const MAX_GENERATION_ATTEMPTS = 3;

/** An error the caller can show to the user as is; status is the HTTP status it maps to. */
export class ExerciseError extends Error {
  readonly status: 404 | 409 | 422 | 502;

  constructor(message: string, status: 404 | 409 | 422 | 502) {
    super(message);
    this.status = status;
  }
}

export interface ExerciseItem {
  n: number;
  sentence: string;
  translation: string;
  hint: string | null;
  /** Deck words the sentence is built from. */
  words: string[];
}

export interface SessionView {
  id: string;
  aspect_id: string;
  aspect_title: string;
  level: number;
  size: number;
  /** A check of a closed aspect rather than a step towards closing it. */
  recheck: boolean;
  status: 'active' | 'passed' | 'failed';
  /** Items answered so far. */
  answered: number;
  /** The item to answer now; null once the session is over. */
  current: ExerciseItem | null;
  /** Set once the session is over. */
  result: { correct: number; passed: boolean; aspect_level: number | 'closed' } | null;
}

export interface AnswerResult {
  correct: boolean;
  expected: string;
  session: SessionView;
}

/** Ignores case and surrounding spaces, but not accents: «ou» and «où» are different words. */
export function checkAnswer(expected: string, given: string): boolean {
  const norm = (s: string) => s.normalize('NFC').trim().toLocaleLowerCase('fr');
  return norm(expected) === norm(given);
}

export function passes(correct: number, size: number): boolean {
  return correct >= Math.ceil(PASS_THRESHOLD * size);
}

const sentenceKey = (item: GeneratedItem) =>
  item.sentence.replace('___', item.answer).normalize('NFC').trim().toLocaleLowerCase('fr');

interface SessionRow {
  id: string;
  aspect_id: string;
  level: number;
  size: number;
  status: 'active' | 'passed' | 'failed';
  correct: number | null;
  recheck: number;
}

interface ItemRow {
  n: number;
  sentence: string;
  translation: string;
  answer: string;
  hint: string | null;
  words: string;
  correct: number | null;
}

function sessionRow(id: string): SessionRow {
  const row = getDb().prepare('SELECT * FROM exercise_sessions WHERE id = ?').get(id) as
    | SessionRow
    | undefined;
  if (!row) throw new ExerciseError('No such session', 404);
  return row;
}

function view(row: SessionRow): SessionView {
  const items = getDb()
    .prepare('SELECT * FROM exercise_items WHERE session_id = ? ORDER BY n')
    .all(row.id) as ItemRow[];
  const next = items.find((i) => i.correct === null);
  const aspect = listAspectsInDependencyOrder().find((a) => a.id === row.aspect_id);
  let result: SessionView['result'] = null;
  if (row.status !== 'active') {
    const progress = getDb()
      .prepare('SELECT level, closed_at FROM grammar_progress WHERE aspect_id = ?')
      .get(row.aspect_id) as { level: number; closed_at: number | null } | undefined;
    result = {
      correct: row.correct ?? 0,
      passed: row.status === 'passed',
      aspect_level: progress?.closed_at != null ? 'closed' : (progress?.level ?? row.level),
    };
  }
  return {
    id: row.id,
    aspect_id: row.aspect_id,
    aspect_title: aspect?.title ?? row.aspect_id,
    level: row.level,
    size: row.size,
    recheck: row.recheck === 1,
    status: row.status,
    answered: items.filter((i) => i.correct !== null).length,
    current:
      row.status === 'active' && next
        ? {
            n: next.n,
            sentence: next.sentence,
            translation: next.translation,
            hint: next.hint,
            words: JSON.parse(next.words) as string[],
          }
        : null,
    result,
  };
}

export function getSession(id: string): SessionView {
  return view(sessionRow(id));
}

function deckWords(): { lemma_display: string; translation: string | null }[] {
  // Pending cards are unreviewed candidates, not yet words of the learner's deck.
  return getDb()
    .prepare(
      `SELECT lemma_display, translation FROM cards WHERE status != 'pending'
       ORDER BY random() LIMIT ?`,
    )
    .all(DECK_WORDS_PER_REQUEST) as { lemma_display: string; translation: string | null }[];
}

/** Keeps items with one gap that use a requested word and that were never served before. */
function usable(
  items: readonly GeneratedItem[],
  words: readonly string[],
  seen: Set<string>,
): GeneratedItem[] {
  const byLower = new Map(words.map((w) => [w.toLocaleLowerCase('fr'), w]));
  const out: GeneratedItem[] = [];
  const stored = getDb().prepare('SELECT 1 FROM exercise_items WHERE key = ?');
  for (const item of items) {
    const used = item.words
      .map((w) => byLower.get(w.trim().toLocaleLowerCase('fr')))
      .filter((w): w is string => w !== undefined);
    const key = sentenceKey(item);
    if (used.length === 0 || seen.has(key) || stored.get(key)) continue;
    seen.add(key);
    out.push({ ...item, words: [...new Set(used)] });
  }
  return out;
}

async function generateItems(
  generator: ExerciseGenerator,
  aspectId: string,
  level: number,
): Promise<GeneratedItem[]> {
  const aspect = listAspectsInDependencyOrder().find((a) => a.id === aspectId);
  if (!aspect) throw new ExerciseError('Unknown aspect', 404);
  const words = deckWords();
  if (words.length === 0) {
    throw new ExerciseError('В колоде нет слов: сначала добавь и проверь карточки', 409);
  }
  const avoid = (
    getDb()
      .prepare(
        `SELECT i.sentence, i.answer FROM exercise_items i
         JOIN exercise_sessions s ON s.id = i.session_id
         WHERE s.aspect_id = ? ORDER BY s.created_at DESC, i.n LIMIT ?`,
      )
      .all(aspectId, AVOID_LIMIT) as { sentence: string; answer: string }[]
  ).map((r) => r.sentence.replace('___', r.answer));

  const names = words.map((w) => w.lemma_display);
  const seen = new Set<string>();
  const items: GeneratedItem[] = [];
  for (
    let attempt = 0;
    attempt < MAX_GENERATION_ATTEMPTS && items.length < SESSION_SIZE;
    attempt++
  ) {
    let batch: GeneratedItem[];
    try {
      batch = await generator.generate({
        aspect: { id: aspect.id, title: aspect.title, topic: aspect.topic, level: aspect.level },
        level,
        count: SESSION_SIZE - items.length,
        words,
        avoid: [...avoid, ...items.map((i) => i.sentence.replace('___', i.answer))],
      });
    } catch (err) {
      throw new ExerciseError(`Не удалось составить задания: ${(err as Error).message}`, 502);
    }
    items.push(...usable(batch, names, seen));
  }
  if (items.length < SESSION_SIZE) {
    throw new ExerciseError('Не удалось составить достаточно новых заданий, попробуй ещё раз', 502);
  }
  return items.slice(0, SESSION_SIZE);
}

/**
 * Starts a session for the aspect at its current level, or returns the unfinished one so a
 * reload does not pay for another generation. A failed generation creates nothing.
 */
export async function startSession(
  aspectId: string,
  generator: ExerciseGenerator,
  now = new Date(),
): Promise<SessionView> {
  const db = getDb();
  if (!listAspectsInDependencyOrder().some((a) => a.id === aspectId)) {
    throw new ExerciseError('Unknown aspect', 404);
  }
  // A closed aspect is only practised again once its recheck is due, at the top level.
  const recheck = isRecheckDue(aspectId, now);
  let level: number = ASPECT_LEVELS;
  if (!recheck) {
    try {
      const state = requireStartable(aspectId);
      level = state.kind === 'in_progress' ? state.level : 1;
    } catch (err) {
      throw new ExerciseError((err as Error).message, 409);
    }
  }

  const open = db
    .prepare(`SELECT * FROM exercise_sessions WHERE aspect_id = ? AND status = 'active'`)
    .get(aspectId) as SessionRow | undefined;
  if (open && open.level === level && (open.recheck === 1) === recheck) return view(open);

  const items = await generateItems(generator, aspectId, level);
  const id = ulid();
  db.transaction(() => {
    // An abandoned session at a level the aspect has since left.
    if (open) {
      db.prepare(`UPDATE exercise_sessions SET status = 'failed', correct = 0 WHERE id = ?`).run(
        open.id,
      );
    }
    db.prepare(
      `INSERT INTO exercise_sessions (id, aspect_id, level, size, status, created_at, recheck)
       VALUES (?, ?, ?, ?, 'active', ?, ?)`,
    ).run(id, aspectId, level, SESSION_SIZE, now.getTime(), recheck ? 1 : 0);
    const insert = db.prepare(
      `INSERT INTO exercise_items (session_id, n, sentence, translation, answer, hint, words, key)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    items.forEach((item, i) => {
      insert.run(
        id,
        i + 1,
        item.sentence,
        item.translation,
        item.answer,
        item.hint ?? null,
        JSON.stringify(item.words),
        sentenceKey(item),
      );
    });
    // The aspect counts as started from its first session; a recheck leaves it closed.
    if (!recheck) setAspectLevel(aspectId, level);
  })();
  return getSession(id);
}

/** Answers the current item; a null answer is «Не знаю» and counts as wrong. */
export function answerCurrent(
  sessionId: string,
  given: string | null,
  now = new Date(),
): AnswerResult {
  const db = getDb();
  const row = sessionRow(sessionId);
  const item = db
    .prepare(
      'SELECT * FROM exercise_items WHERE session_id = ? AND correct IS NULL ORDER BY n LIMIT 1',
    )
    .get(sessionId) as ItemRow | undefined;
  if (row.status !== 'active' || !item) throw new ExerciseError('Session is already over', 409);

  const correct = given !== null && checkAnswer(item.answer, given);
  db.transaction(() => {
    db.prepare(
      'UPDATE exercise_items SET given = ?, correct = ? WHERE session_id = ? AND n = ?',
    ).run(given, correct ? 1 : 0, sessionId, item.n);
    if (item.n === row.size) finish(row, now);
  })();
  return { correct, expected: item.answer, session: getSession(sessionId) };
}

function finish(row: SessionRow, now: Date): void {
  const db = getDb();
  const { n } = db
    .prepare('SELECT count(*) AS n FROM exercise_items WHERE session_id = ? AND correct = 1')
    .get(row.id) as { n: number };
  const passed = passes(n, row.size);
  db.prepare('UPDATE exercise_sessions SET status = ?, correct = ? WHERE id = ?').run(
    passed ? 'passed' : 'failed',
    n,
    row.id,
  );
  if (row.recheck === 1) {
    finishRecheck(row.aspect_id, passed, now);
    return;
  }
  if (!passed) return;
  if (row.level >= ASPECT_LEVELS) closeAspect(row.aspect_id);
  else setAspectLevel(row.aspect_id, row.level + 1);
}

/**
 * A passed recheck pushes the next one further out. A failed one means the grammar has decayed:
 * the aspect reopens at the top level, so it stops counting as closed until one more pass.
 */
function finishRecheck(aspectId: string, passed: boolean, now: Date): void {
  const db = getDb();
  if (passed) {
    db.prepare(
      'UPDATE grammar_progress SET rechecks = rechecks + 1, rechecked_at = ? WHERE aspect_id = ?',
    ).run(now.getTime(), aspectId);
  } else {
    db.prepare(
      'UPDATE grammar_progress SET closed_at = NULL, rechecks = 0, rechecked_at = NULL WHERE aspect_id = ?',
    ).run(aspectId);
  }
}
