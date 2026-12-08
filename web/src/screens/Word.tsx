import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import { api, type Word as WordView } from '../api.ts';
import { GENDER, POS, STATUS } from '../labels.ts';

export function Word() {
  const { uid = '' } = useParams();
  const [word, setWord] = useState<WordView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    api<WordView>(`/words/${uid}`)
      .then(setWord)
      .catch((err: Error) => setError(err.message));
  }, [uid]);

  function play(src: string) {
    audio.current?.pause();
    audio.current = new Audio(src);
    audio.current.play().catch(() => setError('Не удалось воспроизвести звук'));
  }

  const back = (
    <Link to="/words" className="back">
      ‹ Все слова
    </Link>
  );

  if (!word) {
    return (
      <>
        {back}
        {error && <p role="alert">{error}</p>}
      </>
    );
  }

  const meta = [POS[word.pos] ?? word.pos, word.gender && GENDER[word.gender]].filter(Boolean);
  return (
    <>
      {back}
      <div className="card-head">
        <div>
          <h1>{word.lemma_display}</h1>
          <div className="muted">{meta.join(' · ')}</div>
        </div>
        <button
          type="button"
          className="play"
          aria-label="Прослушать слово"
          onClick={() => play(`/api/review/audio/${word.uid}`)}
        >
          ▶
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      {word.media.includes('image') && (
        <img
          className="word-image"
          src={`/api/words/${word.uid}/media/image`}
          alt="Картинка карточки"
        />
      )}
      {word.sentence && (
        <section className="card card-head" aria-label="Пример">
          <p>{word.sentence}</p>
          {word.media.includes('sentence_audio') && (
            <button
              type="button"
              className="play"
              aria-label="Прослушать пример"
              onClick={() => play(`/api/words/${word.uid}/media/sentence_audio`)}
            >
              ▶
            </button>
          )}
        </section>
      )}
      <dl className="rows">
        <dt>Перевод</dt>
        <dd>{word.translation ?? '—'}</dd>
        <dt>Статус</dt>
        <dd>{STATUS[word.status] ?? word.status}</dd>
        {word.book && (
          <>
            <dt>Книга</dt>
            <dd>{word.book}</dd>
          </>
        )}
      </dl>
      {word.sources.length > 0 && (
        <>
          <h2>Источники</h2>
          <ul className="list">
            {word.sources.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}
