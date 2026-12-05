import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import {
  type ComprehensionAnswer,
  type ComprehensionQuestion,
  postJson,
  type ComprehensionTest as TestView,
} from '../api.ts';

function Quote({ q }: { q: ComprehensionQuestion }) {
  return (
    <p className="muted">
      {q.page ? `Стр. ${q.page}: ` : 'В тексте: '}«<span lang="fr">{q.quote}</span>»
    </p>
  );
}

export function ComprehensionTest() {
  const { id = '' } = useParams();
  const [test, setTest] = useState<TestView | null>(null);
  const [feedback, setFeedback] = useState<ComprehensionQuestion | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const started = useRef(false);

  useEffect(() => {
    // Generation is slow and paid; a double effect run must not start it twice.
    if (started.current) return;
    started.current = true;
    postJson<TestView>('/comprehension/tests', { material_id: id })
      .then(setTest)
      .catch((err: Error) => setError(err.message));
  }, [id]);

  async function choose(choice: number) {
    if (!test) return;
    setBusy(true);
    setError(null);
    try {
      const res = await postJson<ComprehensionAnswer>(`/comprehension/tests/${test.id}/answer`, {
        choice,
      });
      setFeedback(res.test.questions[res.test.answered - 1] ?? null);
      setTest(res.test);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const back = <Link to={`/materials/${id}`}>← Материал</Link>;

  if (!test) {
    return (
      <>
        {back}
        {error ? (
          <p role="alert">{error}</p>
        ) : (
          <p className="muted">Составляю вопросы по тексту…</p>
        )}
      </>
    );
  }

  const current = test.questions.find((q) => q.correct === null);

  return (
    <>
      {back}
      <h1>Тест на понимание</h1>
      {error && <p role="alert">{error}</p>}

      {feedback && (
        <section role="status">
          <p>
            {feedback.correct
              ? 'Верно'
              : `Неверно. Верно: ${feedback.options[feedback.answer ?? 0]}`}
          </p>
          <Quote q={feedback} />
          <button type="button" onClick={() => setFeedback(null)}>
            {current ? 'Дальше' : 'Результат'}
          </button>
        </section>
      )}

      {current && !feedback && (
        <section>
          <div className="muted">
            {test.answered + 1} / {test.size}
          </div>
          <p lang="fr">{current.question}</p>
          <div>
            {current.options.map((option, i) => (
              <button type="button" key={option} disabled={busy} onClick={() => void choose(i)}>
                {option}
              </button>
            ))}
          </div>
        </section>
      )}

      {!current && !feedback && (
        <>
          <p>
            {test.correct} из {test.size} верно
          </p>
          <ul className="list">
            {test.questions.map((q) => (
              <li key={q.n}>
                <span lang="fr">{q.question}</span>
                <br />
                {q.correct ? 'Верно' : 'Неверно'}: твой ответ{' '}
                <span lang="fr">{q.options[q.given ?? 0]}</span>
                {!q.correct && (
                  <>
                    {' '}
                    · верно: <span lang="fr">{q.options[q.answer ?? 0]}</span>
                  </>
                )}
                <Quote q={q} />
              </li>
            ))}
          </ul>
          <Link to={`/materials/${id}`}>К материалу</Link>
        </>
      )}
    </>
  );
}
