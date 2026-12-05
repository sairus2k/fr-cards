import type { ExplainedCause, MistakeExplainer } from '../adapters/exercises/types.ts';
import { getDb } from './db.ts';
import { ExerciseError } from './exercises.ts';
import { listAspectsInDependencyOrder } from './grammar.ts';

const MAX_ATTEMPTS = 2;

export interface Mistake {
  n: number;
  sentence: string;
  given: string | null;
  expected: string;
}

export interface Cause {
  title: string;
  explanation: string;
  examples: string[];
  mistakes: Mistake[];
}

export interface Explanation {
  causes: Cause[];
}

interface WrongRow {
  n: number;
  sentence: string;
  translation: string;
  answer: string;
  given: string | null;
}

/** True when every wrong item is in exactly one cause and no cause names anything else. */
function partitions(causes: readonly ExplainedCause[], wrong: readonly number[]): boolean {
  const named = causes.flatMap((c) => c.items).sort((a, b) => a - b);
  const expected = [...wrong].sort((a, b) => a - b);
  return named.length === expected.length && named.every((n, i) => n === expected[i]);
}

function toExplanation(causes: readonly ExplainedCause[], wrong: readonly WrongRow[]): Explanation {
  const byN = new Map(wrong.map((w) => [w.n, w]));
  return {
    causes: causes.map((c) => ({
      title: c.title,
      explanation: c.explanation,
      examples: c.examples,
      mistakes: c.items.map((n) => {
        const w = byN.get(n) as WrongRow;
        return { n, sentence: w.sentence, given: w.given, expected: w.answer };
      }),
    })),
  };
}

/**
 * Groups the mistakes of a finished session by cause. A session without mistakes has no causes
 * and costs no LLM call; a failed explanation stores nothing, so the next request tries again.
 */
export async function explainSession(
  sessionId: string,
  explainer: MistakeExplainer,
): Promise<Explanation> {
  const db = getDb();
  const session = db
    .prepare('SELECT aspect_id, status FROM exercise_sessions WHERE id = ?')
    .get(sessionId) as { aspect_id: string; status: string } | undefined;
  if (!session) throw new ExerciseError('No such session', 404);
  if (session.status === 'active') throw new ExerciseError('Session is not over yet', 409);

  const wrong = db
    .prepare(
      'SELECT n, sentence, translation, answer, given FROM exercise_items WHERE session_id = ? AND correct = 0 ORDER BY n',
    )
    .all(sessionId) as WrongRow[];
  if (wrong.length === 0) return { causes: [] };

  const stored = db
    .prepare('SELECT causes FROM exercise_explanations WHERE session_id = ?')
    .get(sessionId) as { causes: string } | undefined;
  if (stored) return toExplanation(JSON.parse(stored.causes) as ExplainedCause[], wrong);

  const aspect = listAspectsInDependencyOrder().find((a) => a.id === session.aspect_id);
  if (!aspect) throw new ExerciseError('Unknown aspect', 404);
  const request = {
    aspect: { id: aspect.id, title: aspect.title, topic: aspect.topic, level: aspect.level },
    mistakes: wrong.map((w) => ({
      n: w.n,
      sentence: w.sentence,
      translation: w.translation,
      expected: w.answer,
      given: w.given,
    })),
  };
  const nums = wrong.map((w) => w.n);
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    let causes: ExplainedCause[];
    try {
      causes = await explainer.explain(request);
    } catch (err) {
      throw new ExerciseError(`Не удалось разобрать ошибки: ${(err as Error).message}`, 502);
    }
    if (!partitions(causes, nums)) continue;
    db.prepare('INSERT INTO exercise_explanations (session_id, causes) VALUES (?, ?)').run(
      sessionId,
      JSON.stringify(causes),
    );
    return toExplanation(causes, wrong);
  }
  throw new ExerciseError('Не удалось разобрать ошибки, попробуй ещё раз', 502);
}
