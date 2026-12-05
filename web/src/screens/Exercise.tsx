import { type FormEvent, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import {
  api,
  type ExerciseAnswer,
  type ExerciseExplanation,
  type ExerciseSession,
  postJson,
} from '../api.ts';
import { plural } from '../plural.ts';

const MISTAKES = ['', 'Одна ошибка сводится', 'Две ошибки сводятся', 'Три ошибки сводятся'];
const CAUSES = ['', 'одной причине', 'двум причинам', 'трём причинам'];

function summary(mistakes: number, causes: number): string {
  const m =
    MISTAKES[mistakes] ??
    `${mistakes} ${plural(mistakes, 'ошибка сводится', 'ошибки сводятся', 'ошибок сводятся')}`;
  return `${m} к ${CAUSES[causes] ?? `${causes} причинам`}.`;
}

export function Exercise() {
  const { aspectId = '' } = useParams();
  const [session, setSession] = useState<ExerciseSession | null>(null);
  const [feedback, setFeedback] = useState<{ correct: boolean; expected: string } | null>(null);
  const [answer, setAnswer] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [explanation, setExplanation] = useState<ExerciseExplanation | null>(null);
  const [explainError, setExplainError] = useState<string | null>(null);
  const started = useRef(false);

  function start() {
    setSession(null);
    setFeedback(null);
    setExplanation(null);
    setExplainError(null);
    setError(null);
    postJson<ExerciseSession>('/exercises/sessions', { aspect_id: aspectId })
      .then(setSession)
      .catch((err: Error) => setError(err.message));
  }

  // biome-ignore lint/correctness/useExhaustiveDependencies: runs once per mount; start only reads aspectId
  useEffect(() => {
    // Generation is slow and paid; a double effect run must not start two sessions.
    if (started.current) return;
    started.current = true;
    start();
  }, [aspectId]);

  const sessionId = session?.id;
  const over = session?.result != null;
  useEffect(() => {
    if (!sessionId || !over) return;
    let live = true;
    api<ExerciseExplanation>(`/exercises/sessions/${sessionId}/explanation`)
      .then((e) => live && setExplanation(e))
      .catch((err: Error) => live && setExplainError(err.message));
    return () => {
      live = false;
    };
  }, [sessionId, over]);

  async function submit(given: string | null) {
    if (!session) return;
    setBusy(true);
    setError(null);
    try {
      const res = await postJson<ExerciseAnswer>(`/exercises/sessions/${session.id}/answer`, {
        answer: given,
      });
      setFeedback({ correct: res.correct, expected: res.expected });
      setSession(res.session);
      setAnswer('');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const check = (e: FormEvent) => {
    e.preventDefault();
    void submit(answer);
  };

  if (!session) {
    return (
      <>
        <Link to="/topics">← Темы</Link>
        {error ? (
          <p role="alert">{error}</p>
        ) : (
          <p className="muted">Составляю задания из слов твоей колоды…</p>
        )}
      </>
    );
  }

  const { current, result } = session;
  const lastWords = current?.words ?? [];

  return (
    <>
      <Link to="/topics">← Темы</Link>
      <h1>{session.aspect_title}</h1>
      <div className="muted">Уровень {session.level} · вставь слово</div>

      {feedback && (
        <p role="status">
          {feedback.correct ? 'Верно' : `Неверно. Верно: ${feedback.expected}`}
          {current && (
            <>
              {' '}
              <button type="button" onClick={() => setFeedback(null)}>
                Дальше
              </button>
            </>
          )}
        </p>
      )}

      {result && !feedback && (
        <>
          <p>
            {result.correct} из {session.size} верно
          </p>
          {explanation && explanation.causes.length > 0 && (
            <p>{summary(session.size - result.correct, explanation.causes.length)}</p>
          )}
          {!explanation && !explainError && result.correct < session.size && (
            <p className="muted">Разбираю ошибки…</p>
          )}
          {explainError && <p role="alert">{explainError}</p>}
          {explanation?.causes.map((cause) => (
            <section key={cause.title}>
              <h2>
                {cause.title} — {cause.mistakes.length}{' '}
                {plural(cause.mistakes.length, 'ошибка', 'ошибки', 'ошибок')}
              </h2>
              <ul>
                {cause.mistakes.map((m) => (
                  <li key={m.n}>
                    <span lang="fr">{m.sentence}</span>
                    <br />
                    Твой ответ: <span lang="fr">{m.given ?? '—'}</span> · Верно:{' '}
                    <span lang="fr">{m.expected}</span>
                  </li>
                ))}
              </ul>
              <p>{cause.explanation}</p>
              <ul lang="fr">
                {cause.examples.map((ex) => (
                  <li key={ex}>{ex}</li>
                ))}
              </ul>
            </section>
          ))}
          <p>
            {result.passed
              ? result.aspect_level === 'closed'
                ? 'Аспект закрыт.'
                : `Уровень пройден, теперь уровень ${result.aspect_level}.`
              : `Уровень остаётся ${session.level}. Правила те же, предложения новые.`}
          </p>
          <Link to="/topics" className="button">
            Позже
          </Link>{' '}
          <button type="button" className="primary" onClick={start}>
            Новый тест
          </button>
        </>
      )}

      {result && feedback && (
        <button type="button" onClick={() => setFeedback(null)}>
          Результат
        </button>
      )}

      {current && !feedback && (
        <form onSubmit={check}>
          <div className="muted">
            {current.n} / {session.size}
          </div>
          <p lang="fr">{current.sentence}</p>
          <p className="muted">{current.translation}</p>
          <label className="field">
            Ответ
            <input
              value={answer}
              onChange={(e) => setAnswer(e.target.value)}
              autoCapitalize="none"
              autoCorrect="off"
              autoComplete="off"
              spellCheck={false}
            />
          </label>
          {current.hint && <p className="muted">{current.hint}</p>}
          <p className="muted">
            Новое предложение из слов твоей колоды: {lastWords.join(', ')}. Повторно оно не
            появится.
          </p>
          {error && <p role="alert">{error}</p>}
          <button type="button" disabled={busy} onClick={() => void submit(null)}>
            Не знаю
          </button>{' '}
          <button type="submit" className="primary" disabled={busy || answer.trim() === ''}>
            Проверить
          </button>
        </form>
      )}
    </>
  );
}
