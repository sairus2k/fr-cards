import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { api, type HardWord, type ReviewQueue, type WordListItem } from '../api.ts';
import { POS, STATUS } from '../labels.ts';
import { plural } from '../plural.ts';

/**
 * Lower case without accents, so «ecole» finds «école». `from` maps each folded character back
 * to its index in the original text, which is what the highlight needs.
 */
function fold(text: string): { folded: string; from: number[] } {
  let folded = '';
  const from: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const piece = text[i]!.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
    folded += piece;
    for (let k = 0; k < piece.length; k++) from.push(i);
  }
  return { folded, from };
}

/** The [start, end) range of the original text that matches the folded query. */
function findMatch(text: string | null, query: string): [number, number] | null {
  if (!text || !query) return null;
  const { folded, from } = fold(text);
  const at = folded.indexOf(query);
  if (at < 0) return null;
  return [from[at]!, from[at + query.length - 1]! + 1];
}

function Marked({ text, query }: { text: string; query: string }) {
  const match = findMatch(text, query);
  if (!match) return <>{text}</>;
  const [start, end] = match;
  return (
    <>
      {text.slice(0, start)}
      <mark>{text.slice(start, end)}</mark>
      {text.slice(end)}
    </>
  );
}

function WordRow({ word, query }: { word: WordListItem; query: string }) {
  const pushed = word.status === 'pushed';
  const meta = [POS[word.pos] ?? word.pos, word.gender, pushed && STATUS.pushed].filter(Boolean);
  return (
    <li>
      <Link to={`/words/${word.uid}`} className="word-row">
        <span className="word-main">
          <strong>
            <Marked text={word.lemma_display} query={query} />
          </strong>
          <span className="muted">{meta.join(' · ')}</span>
        </span>
        <span className="word-side">
          {word.translation && (
            <span>
              <Marked text={word.translation} query={query} />
            </span>
          )}
          {!pushed && <span className="tag">{STATUS[word.status] ?? word.status}</span>}
        </span>
      </Link>
    </li>
  );
}

function matches(word: WordListItem, query: string): boolean {
  return [word.lemma, word.lemma_display, word.translation].some(
    (text) => text && fold(text).folded.includes(query),
  );
}

function groupByLetter(words: WordListItem[]) {
  const groups: { letter: string; words: WordListItem[] }[] = [];
  for (const word of words) {
    const letter = fold(word.lemma).folded.charAt(0).toUpperCase();
    const last = groups.at(-1);
    if (last?.letter === letter) last.words.push(word);
    else groups.push({ letter, words: [word] });
  }
  return groups;
}

function ReviewBanner() {
  const [queue, setQueue] = useState<ReviewQueue | null>(null);

  useEffect(() => {
    api<ReviewQueue>('/review')
      .then(setQueue)
      .catch(() => setQueue(null));
  }, []);

  if (!queue?.material || !queue.current) return null;
  const waiting = queue.remaining + 1;
  return (
    <Link to="/words/review" className="card banner review-banner">
      <strong>
        {waiting} {plural(waiting, 'слово ждёт', 'слова ждут', 'слов ждут')} ревью
      </strong>
      <span>{queue.material.source}</span>
    </Link>
  );
}

function HardWordCard() {
  const [word, setWord] = useState<HardWord | null>(null);

  // A missing word is not an error: the card just stays out of the screen.
  useEffect(() => {
    api<HardWord | null>('/hard-word')
      .then(setWord)
      .catch(() => setWord(null));
  }, []);

  if (!word) return null;
  return (
    <section className="card" aria-label="Трудное слово недели">
      <h2>Трудное слово недели</h2>
      <p>
        <Link to={`/words/${word.uid}`}>
          <strong>{word.lemma_display}</strong>
        </Link>{' '}
        — {word.lapses} {plural(word.lapses, 'ошибка', 'ошибки', 'ошибок')} в Anki
      </p>
      <p style={{ whiteSpace: 'pre-wrap' }}>{word.hint}</p>
      {word.pushed && <p className="muted">Подсказка добавлена на оборот карточки.</p>}
    </section>
  );
}

export function Words() {
  const [words, setWords] = useState<WordListItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [input, setInput] = useState('');
  const query = fold(useDeferredValue(input).trim()).folded;

  useEffect(() => {
    api<WordListItem[]>('/words')
      .then(setWords)
      .catch((err: Error) => setError(err.message));
  }, []);

  const found = useMemo(
    () => (words && query ? words.filter((w) => matches(w, query)) : words),
    [words, query],
  );

  return (
    <>
      <h1>Слова</h1>
      <ReviewBanner />
      <HardWordCard />
      <div className="search">
        <input
          type="search"
          className="search-input"
          aria-label="Поиск"
          placeholder="Слово или перевод"
          value={input}
          onChange={(e) => setInput(e.target.value)}
        />
        {input && (
          <button type="button" aria-label="Очистить" onClick={() => setInput('')}>
            ×
          </button>
        )}
      </div>
      {error && <p role="alert">{error}</p>}
      {words && found && (
        <>
          <p className="muted">
            {query
              ? `${found.length} из ${words.length}`
              : `${words.length} ${plural(words.length, 'слово', 'слова', 'слов')} · по алфавиту`}
          </p>
          {words.length === 0 && (
            <p className="empty">Слов пока нет. Они появятся после ревью первого материала.</p>
          )}
          {query ? (
            <ul className="word-list">
              {found.map((w) => (
                <WordRow key={w.uid} word={w} query={query} />
              ))}
            </ul>
          ) : (
            groupByLetter(found).map((g) => (
              <section key={g.letter} aria-label={g.letter}>
                <h2 className="letter">{g.letter}</h2>
                <ul className="word-list">
                  {g.words.map((w) => (
                    <WordRow key={w.uid} word={w} query="" />
                  ))}
                </ul>
              </section>
            ))
          )}
        </>
      )}
    </>
  );
}
