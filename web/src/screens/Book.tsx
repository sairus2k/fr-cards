import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { api, type Book as BookData, type BookUnit, postJson } from '../api.ts';

function plural(n: number, one: string, few: string, many: string): string {
  const last = n % 10;
  if (n % 100 >= 11 && n % 100 <= 14) return many;
  if (last === 1) return one;
  if (last >= 2 && last <= 4) return few;
  return many;
}

function unitName(u: BookUnit): string {
  return u.title ? `${u.label} · ${u.title}` : u.label;
}

function pastStatus(unclosed: number): string {
  if (unclosed === 0) return 'пройден';
  return `${unclosed} ${plural(unclosed, 'аспект не закрыт', 'аспекта не закрыты', 'аспектов не закрыты')}`;
}

function Unmatched({ unit }: { unit: BookUnit }) {
  if (unit.unmatched.length === 0) return null;
  return <div className="muted">Нет в каталоге: {unit.unmatched.join(', ')}</div>;
}

export function Book() {
  const [book, setBook] = useState<BookData | null>(null);
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<BookData>('/books/current')
      .then(setBook)
      .catch((err: Error) => {
        // 404 is the normal state before the first book is imported.
        if (err.message === 'No book yet') setMissing(true);
        else setError(err.message);
      });
  }, []);

  async function advance() {
    if (!book) return;
    setBusy(true);
    setError(null);
    try {
      setBook(await postJson<BookData>(`/books/${book.id}/advance`));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (missing) {
    return (
      <>
        <h1>Книга</h1>
        <p className="empty">Загрузи оглавление учебника: из него возьмётся порядок тем.</p>
        <Link to="/book/new" className="button">
          Загрузить оглавление
        </Link>
      </>
    );
  }

  const next = book?.units.find((u) => u.n === book.current_unit + 1);

  return (
    <>
      <h1>Книга</h1>
      {error && <p role="alert">{error}</p>}
      {book && (
        <>
          <p>
            <strong>{book.title}</strong> — Учебник · задаёт порядок тем
            <span className="muted">
              {' '}
              {book.current_unit} / {book.units.length}
            </span>
          </p>
          <ul className="list">
            {book.units.map((u) => (
              <li key={u.n}>
                <strong>{unitName(u)}</strong>
                {u.state === 'past' && <span> — {pastStatus(u.unclosed ?? 0)}</span>}
                {u.state === 'current' && <span> — Я здесь</span>}
                {u.state === 'current' && u.pending && (
                  <dl className="rows">
                    <dt>Слова</dt>
                    <dd>
                      <Link to="/words">{u.pending.words} ждут ревью</Link>
                    </dd>
                    <dt>Грамматика</dt>
                    <dd>
                      <Link to="/topics">
                        {u.pending.grammar_materials}{' '}
                        {plural(
                          u.pending.grammar_materials,
                          'материал ждёт',
                          'материала ждут',
                          'материалов ждут',
                        )}{' '}
                        разбора
                      </Link>
                    </dd>
                    <dt>Тексты</dt>
                    <dd>
                      <Link to="/materials">
                        {u.pending.tests} {plural(u.pending.tests, 'тест', 'теста', 'тестов')} на
                        понимание по запросу
                      </Link>
                    </dd>
                  </dl>
                )}
                {u.state === 'future' && u.aspects.length > 0 && (
                  <div className="muted">
                    План: {u.aspects.map((a) => a.title).join(', ')}
                    {book.later.some((l) => l.unit_n === u.n) && ' · откроется здесь'}
                  </div>
                )}
                <Unmatched unit={u} />
              </li>
            ))}
          </ul>
          <p className="muted">
            План взят из оглавления при загрузке. Карточки и темы следующих юнитов создаются, когда
            ты до них дойдёшь.
          </p>
          {next && (
            <button type="button" className="primary" disabled={busy} onClick={advance}>
              Перейти к {next.label}
            </button>
          )}
        </>
      )}
    </>
  );
}
