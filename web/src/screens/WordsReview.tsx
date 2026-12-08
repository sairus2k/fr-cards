import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { api, type ReviewCard, type ReviewQueue } from '../api.ts';
import { GENDER, POS } from '../labels.ts';

function CardEditor({
  card,
  busy,
  onSave,
  onCancel,
}: {
  card: ReviewCard;
  busy: boolean;
  onSave: (edit: { lemma_display: string; translation: string; sentence: string }) => void;
  onCancel: () => void;
}) {
  const [lemma, setLemma] = useState(card.lemma_display);
  const [translation, setTranslation] = useState(card.translation ?? '');
  const [sentence, setSentence] = useState(card.sentence ?? '');
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSave({ lemma_display: lemma, translation, sentence });
      }}
    >
      <label className="field">
        Слово
        <input value={lemma} onChange={(e) => setLemma(e.target.value)} required />
      </label>
      <label className="field">
        Перевод
        <input value={translation} onChange={(e) => setTranslation(e.target.value)} />
      </label>
      <label className="field">
        Пример
        <textarea value={sentence} onChange={(e) => setSentence(e.target.value)} rows={3} />
      </label>
      <div className="actions">
        <button type="button" onClick={onCancel}>
          Отмена
        </button>
        <button type="submit" className="primary" disabled={busy}>
          Сохранить
        </button>
      </div>
    </form>
  );
}

export function WordsReview() {
  const [queue, setQueue] = useState<ReviewQueue | null>(null);
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const audio = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    api<ReviewQueue>('/review')
      .then(setQueue)
      .catch((err: Error) => setError(err.message));
  }, []);

  const act = useCallback(async (path: string, body?: unknown, method = 'POST') => {
    setBusy(true);
    setError(null);
    try {
      const next = await api<ReviewQueue>(path, {
        method,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body ?? {}),
      });
      setQueue(next);
      setEditing(false);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }, []);

  function play(uid: string) {
    audio.current?.pause();
    audio.current = new Audio(`/api/review/audio/${uid}`);
    audio.current.play().catch(() => setError('Не удалось воспроизвести звук'));
  }

  if (!queue) {
    return (
      <>
        <Link to="/words" className="back">
          ‹ Все слова
        </Link>
        <h1>Слова</h1>
        {error && <p role="alert">{error}</p>}
      </>
    );
  }

  const { material, current } = queue;
  if (!material || !current) {
    return (
      <>
        <Link to="/words" className="back">
          ‹ Все слова
        </Link>
        <h1>Слова</h1>
        <p className="empty">
          Новых слов на ревью нет. Они появятся, когда ты обработаешь материал.
        </p>
        <Link to="/materials/new" className="button">
          Добавить материал
        </Link>
      </>
    );
  }

  const base = `/review/${material.id}`;
  const meta = [POS[current.pos] ?? current.pos, current.gender && GENDER[current.gender]].filter(
    Boolean,
  );

  return (
    <>
      <Link to="/words" className="back">
        ‹ Все слова
      </Link>
      <h1>Слова</h1>
      <p className="muted">
        {material.source} · <strong>{queue.position}</strong> / {queue.total}
      </p>
      {error && <p role="alert">{error}</p>}
      <section className="card" aria-label="Карточка">
        {editing ? (
          <CardEditor
            card={current}
            busy={busy}
            onCancel={() => setEditing(false)}
            onSave={(edit) =>
              void act(
                `${base}/${current.uid}`,
                {
                  lemma_display: edit.lemma_display,
                  translation: edit.translation || null,
                  sentence: edit.sentence || null,
                },
                'PATCH',
              )
            }
          />
        ) : (
          <>
            <div className="card-head">
              <h2>{current.lemma_display}</h2>
              <button type="button" aria-label="Прослушать" onClick={() => play(current.uid)}>
                ▶
              </button>
            </div>
            <div className="muted">{meta.join(' · ')}</div>
            {current.sentence && (
              <p>
                {current.sentence}
                <br />
                <span className="muted">
                  {current.page ? `Пример из текста, фото ${current.page}` : 'Пример из текста'}
                </span>
              </p>
            )}
            <dl className="rows">
              <dt>Перевод</dt>
              <dd>{current.translation ?? '—'}</dd>
              <dt>Картинка</dt>
              <dd>сгенерируется после принятия</dd>
              <dt>Колода</dt>
              <dd>{current.deck.replace('::', ' · ')}</dd>
            </dl>
            {current.existing && <p className="muted">Уже в базе · добавится источник</p>}
          </>
        )}
      </section>
      {!editing && (
        <div className="actions">
          <button
            type="button"
            disabled={busy}
            onClick={() => void act(`${base}/${current.uid}/skip`)}
          >
            Пропустить
          </button>
          <button
            type="button"
            disabled={busy || current.existing}
            onClick={() => setEditing(true)}
          >
            Править
          </button>
          <button
            type="button"
            className="primary"
            disabled={busy}
            onClick={() => void act(`${base}/${current.uid}/accept`)}
          >
            Принять
          </button>
        </div>
      )}

      {queue.upcoming.length > 0 && (
        <>
          <h2>Дальше</h2>
          <ul className="list">
            {queue.upcoming.map((u) => (
              <li key={u.uid}>
                <strong>{u.lemma_display}</strong> — {POS[u.pos] ?? u.pos} ·{' '}
                {u.existing ? 'уже в базе · + источник' : 'новое'}
              </li>
            ))}
          </ul>
          <button type="button" disabled={busy} onClick={() => void act(`${base}/accept-all`)}>
            Принять все оставшиеся ({queue.remaining + 1})
          </button>
        </>
      )}
    </>
  );
}
