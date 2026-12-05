import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { api, type Finding, type GrammarReview, postJson } from '../api.ts';
import { plural } from '../plural.ts';

type Action = 'topic' | 'lexis';

function heading(f: Finding): string {
  const a = f.aspect;
  if (!a) return `Нет в каталоге — ${f.phrase}`;
  const what = `${a.level} — ${a.topic} · ${a.title}`;
  switch (f.group) {
    case 'new_topic':
      return `Новая тема · ${what}`;
    case 'new_aspect':
      return `Новый аспект · ${what}`;
    case 'known':
      return `Уже есть · + источник — ${a.topic} · ${a.title}`;
    default:
      return `Выше цели · ${what}`;
  }
}

function note(f: Finding): string | null {
  switch (f.group) {
    case 'new_aspect':
      return 'Тема уже открыта, добавится аспект';
    case 'known':
      return f.aspect?.closed ? 'Аспект закрыт, статус не меняется' : 'Статус не меняется';
    case 'above_goal':
      return 'Отложен: откроется, если поднять цель';
    case 'not_in_catalog':
      return 'Похожей темы нет. Создать новую или отправить в лексику?';
    default:
      return null;
  }
}

export function TopicsReview() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const materialParam = params.get('material');
  const [review, setReview] = useState<GrammarReview | null>(null);
  const [checked, setChecked] = useState<Set<number>>(new Set());
  // A finding not in the catalog counts as checked once a button is chosen.
  const [actions, setActions] = useState<Map<number, Action>>(new Map());
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<GrammarReview>(`/grammar-review${materialParam ? `?material=${materialParam}` : ''}`)
      .then((r) => {
        setReview(r);
        setChecked(
          new Set(
            r.items.filter((f) => f.group !== 'above_goal' && f.aspect !== null).map((f) => f.id),
          ),
        );
      })
      .catch((err: Error) => setError(err.message));
  }, [materialParam]);

  function toggle(id: number) {
    const next = new Set(checked);
    if (!next.delete(id)) next.add(id);
    setChecked(next);
  }

  function choose(id: number, action: Action) {
    const next = new Map(actions);
    if (next.get(id) === action) next.delete(id);
    else next.set(id, action);
    setActions(next);
  }

  const items = review?.items ?? [];
  const selected = items.filter((f) => (f.aspect ? checked.has(f.id) : actions.has(f.id)));

  async function apply() {
    if (!review?.material) return;
    setBusy(true);
    setError(null);
    try {
      await postJson(`/grammar-review/${review.material.id}/apply`, {
        items: selected.map((f) => ({ id: f.id, action: actions.get(f.id) })),
      });
      navigate('/topics');
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <>
      <Link to="/topics">← Темы</Link>
      <h1>Грамматика из материала</h1>
      {error && <p role="alert">{error}</p>}
      {review && !review.material && <p className="empty">Новых тем на ревью нет</p>}
      {review?.material && (
        <>
          <p className="muted">{review.material.source}</p>
          <ul className="list">
            {items.map((f) => (
              <li key={f.id}>
                {f.aspect ? (
                  <label>
                    <input
                      type="checkbox"
                      checked={checked.has(f.id)}
                      onChange={() => toggle(f.id)}
                    />{' '}
                    <strong>{heading(f)}</strong>
                  </label>
                ) : (
                  <strong>{heading(f)}</strong>
                )}
                {note(f) && <div className="muted">{note(f)}</div>}
                <div className="muted">
                  {f.page ? `стр. ${f.page}: ` : ''}„{f.quote}“
                </div>
                {!f.aspect && (
                  <div>
                    <button
                      type="button"
                      aria-pressed={actions.get(f.id) === 'topic'}
                      onClick={() => choose(f.id, 'topic')}
                    >
                      Новая тема
                    </button>{' '}
                    <button
                      type="button"
                      aria-pressed={actions.get(f.id) === 'lexis'}
                      onClick={() => choose(f.id, 'lexis')}
                    >
                      В лексику
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
          <button type="button" className="primary" disabled={busy} onClick={apply}>
            Применить {selected.length}{' '}
            {plural(selected.length, 'изменение', 'изменения', 'изменений')}
          </button>
        </>
      )}
    </>
  );
}
