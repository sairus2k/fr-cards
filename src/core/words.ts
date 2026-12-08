import { getCard, getDb, getMedia, getSources } from './db.ts';
import type { CardStatus, MediaKind, PartOfSpeech } from './schema.ts';

export interface WordListItem {
  uid: string;
  lemma: string;
  lemma_display: string;
  pos: PartOfSpeech;
  gender: 'm' | 'f' | null;
  translation: string | null;
  status: CardStatus;
}

export interface Word extends WordListItem {
  sentence: string | null;
  book: string | null;
  sources: string[];
  media: MediaKind[];
}

const french = new Intl.Collator('fr');

/** Every card, in dictionary order of the lemma (articles are not part of it). */
export function listWords(): WordListItem[] {
  const rows = getDb()
    .prepare('SELECT uid, lemma, lemma_display, pos, gender, translation, status FROM cards')
    .all() as WordListItem[];
  return rows.sort((a, b) => french.compare(a.lemma, b.lemma) || a.pos.localeCompare(b.pos));
}

export function getWord(uid: string): Word | undefined {
  const card = getCard(uid);
  if (!card) return undefined;
  const { lemma, lemma_display, pos, gender, translation, status, sentence, book } = card;
  return {
    uid,
    lemma,
    lemma_display,
    pos,
    gender,
    translation,
    status,
    sentence,
    book,
    sources: getSources(uid),
    media: getMedia(uid).map((m) => m.kind),
  };
}
