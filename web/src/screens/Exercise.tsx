import { type FormEvent, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import { type ExerciseAnswer, type ExerciseSession, postJson } from '../api.ts';

export function Exercise() {
  const { aspectId = '' } = useParams();
  const [session, setSession] = useState<ExerciseSession | null>(null);
  const [feedback, setFeedback] = useState<{ correct: boolean; expected: string } | null>(null);
  const [answer, setAnswer] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const started = useRef(false);

  useEffect(() => {
    // Generation is slow and paid; a double effect run must not start two sessions.
    if (started.current) return;
    started.current = true;
    postJson<ExerciseSession>('/exercises/sessions', { aspect_id: aspectId })
      .then(setSession)
      .catch((err: Error) => setError(err.message));
  }, [aspectId]);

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
          <p>
            {result.passed
              ? result.aspect_level === 'closed'
                ? 'Аспект закрыт.'
                : `Уровень пройден, теперь уровень ${result.aspect_level}.`
              : `Уровень остаётся ${session.level}.`}
          </p>
          <Link to="/topics" className="button">
            К темам
          </Link>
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
