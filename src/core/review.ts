import { buildUid } from './card.ts';
import { getCard, getDb } from './db.ts';
import type { CardRow, PartOfSpeech } from './schema.ts';

export interface ReviewCard {
  uid: string;
  lemma_display: string;
  pos: PartOfSpeech;
  gender: 'm' | 'f' | null;
  sentence: string | null;
  /** Photo page the sentence was found on; null for pasted text or when it matches no page. */
  page: number | null;
  translation: string | null;
  book: string | null;
  existing: boolean;
}

export interface ReviewQueue {
  material: { id: string; source: string } | null;
  /** 1-based number of the current card within its material. */
  position: number;
  total: number;
  current: ReviewCard | null;
  upcoming: { uid: string; lemma_display: string; pos: PartOfSpeech; existing: boolean }[];
  /** Cards still undecided after the current one. */
  remaining: number;
}

/** An error the caller can show to the user as is; status is the HTTP status it maps to. */
export class ReviewError extends Error {
  readonly status: 404 | 409 | 422;

  constructor(message: string, status: 404 | 409 | 422) {
    super(message);
    this.status = status;
  }
}

interface QueueRow {
  card_uid: string;
  existing: number;
  decision: string | null;
}

function undecided(materialId: string): QueueRow[] {
  return getDb()
    .prepare(
      `SELECT card_uid, existing, decision FROM material_cards
       WHERE material_id = ? AND decision IS NULL ORDER BY position`,
    )
    .all(materialId) as QueueRow[];
}

function pageOf(materialId: string, sentence: string | null): number | null {
  if (!sentence) return null;
  const pages = getDb()
    .prepare('SELECT n, text FROM material_pages WHERE material_id = ? ORDER BY n')
    .all(materialId) as { n: number; text: string | null }[];
  return pages.find((p) => p.text?.includes(sentence))?.n ?? null;
}

function toReviewCard(materialId: string, card: CardRow, existing: boolean): ReviewCard {
  return {
    uid: card.uid,
    lemma_display: card.lemma_display,
    pos: card.pos,
    gender: card.gender,
    sentence: card.sentence,
    page: pageOf(materialId, card.sentence),
    translation: card.translation,
    book: card.book,
    existing,
  };
}

/** The queue of the oldest material that still has undecided cards. */
export function getReviewQueue(): ReviewQueue {
  const db = getDb();
  const material = db
    .prepare(
      `SELECT m.id, m.source FROM materials m
       WHERE EXISTS (SELECT 1 FROM material_cards mc WHERE mc.material_id = m.id AND mc.decision IS NULL)
       ORDER BY m.created_at, m.id LIMIT 1`,
    )
    .get() as { id: string; source: string } | undefined;
  if (!material) {
    return { material: null, position: 0, total: 0, current: null, upcoming: [], remaining: 0 };
  }
  const rows = undecided(material.id);
  const { total } = db
    .prepare('SELECT COUNT(*) AS total FROM material_cards WHERE material_id = ?')
    .get(material.id) as { total: number };
  const cards = rows.flatMap((r) => {
    const card = getCard(r.card_uid);
    return card ? [{ card, existing: !!r.existing }] : [];
  });
  const [first, ...rest] = cards;
  return {
    material,
    position: total - rows.length + 1,
    total,
    current: first ? toReviewCard(material.id, first.card, first.existing) : null,
    upcoming: rest.map(({ card, existing }) => ({
      uid: card.uid,
      lemma_display: card.lemma_display,
      pos: card.pos,
      existing,
    })),
    remaining: rest.length,
  };
}

function requireUndecided(materialId: string, uid: string): QueueRow {
  const row = undecided(materialId).find((r) => r.card_uid === uid);
  if (!row) throw new ReviewError('Card is not waiting for review', 404);
  return row;
}

function decide(materialId: string, uid: string, decision: 'accept' | 'merge' | 'skip') {
  getDb()
    .prepare('UPDATE material_cards SET decision = ? WHERE material_id = ? AND card_uid = ?')
    .run(decision, materialId, uid);
}

/** Same rule as `review --accept-all`: a word that is already in the database is only merged. */
function acceptRow(materialId: string, row: QueueRow): boolean {
  const card = getCard(row.card_uid);
  if (!card || row.existing || card.status !== 'pending') {
    decide(materialId, row.card_uid, card ? 'merge' : 'skip');
    return false;
  }
  getDb()
    .prepare("UPDATE cards SET status = 'reviewed', updated_at = ? WHERE uid = ?")
    .run(Date.now(), card.uid);
  decide(materialId, card.uid, 'accept');
  return true;
}

/** Returns the uids that became reviewed cards and now need enriching and pushing. */
export function acceptCard(materialId: string, uid: string): string[] {
  const db = getDb();
  return db.transaction(() =>
    acceptRow(materialId, requireUndecided(materialId, uid)) ? [uid] : [],
  )();
}

export function acceptRemaining(materialId: string): string[] {
  const db = getDb();
  return db.transaction(() =>
    undecided(materialId).flatMap((row) => (acceptRow(materialId, row) ? [row.card_uid] : [])),
  )();
}

/** A rejected new word is dropped, unless another material is still waiting to review it. */
export function skipCard(materialId: string, uid: string): void {
  const db = getDb();
  db.transaction(() => {
    const row = requireUndecided(materialId, uid);
    decide(materialId, uid, 'skip');
    const card = getCard(uid);
    const wanted = db
      .prepare('SELECT 1 FROM material_cards WHERE card_uid = ? AND decision IS NULL')
      .get(uid);
    if (card && !row.existing && card.status === 'pending' && !wanted) {
      db.prepare('DELETE FROM cards WHERE uid = ?').run(uid);
    }
  })();
}

export interface CardEdit {
  lemma_display: string;
  translation: string | null;
  sentence: string | null;
}

const ARTICLE = /^(le|la|les|l['’])\s*/i;

function lemmaOf(display: string, pos: PartOfSpeech): string {
  const lemma = display.trim().toLowerCase();
  return pos === 'noun' ? lemma.replace(ARTICLE, '') : lemma;
}

/**
 * Changing the lemma changes the card's uid (it is derived from lemma and pos), so the rows
 * that point at it move with it; the old word's audio no longer matches and is dropped.
 */
export function editCard(materialId: string, uid: string, edit: CardEdit): string {
  const db = getDb();
  return db.transaction(() => {
    const row = requireUndecided(materialId, uid);
    const card = getCard(uid);
    if (!card || row.existing) throw new ReviewError('Only new words can be edited', 409);
    const display = edit.lemma_display.trim();
    const lemma = lemmaOf(display, card.pos);
    if (!lemma) throw new ReviewError('Word is required', 422);
    const newUid = buildUid(lemma, card.pos);
    if (newUid !== uid) {
      if (getCard(newUid)) throw new ReviewError('This word is already in the database', 409);
      db.pragma('defer_foreign_keys = ON');
      for (const table of ['sources', 'media']) {
        db.prepare(`UPDATE ${table} SET card_uid = ? WHERE card_uid = ?`).run(newUid, uid);
      }
      db.prepare('UPDATE material_cards SET card_uid = ? WHERE card_uid = ?').run(newUid, uid);
      db.prepare('UPDATE cards SET uid = ?, lemma = ? WHERE uid = ?').run(newUid, lemma, uid);
      db.prepare("DELETE FROM media WHERE card_uid = ? AND kind = 'word_audio'").run(newUid);
    }
    db.prepare(
      'UPDATE cards SET lemma_display = ?, translation = ?, sentence = ?, updated_at = ? WHERE uid = ?',
    ).run(
      display,
      edit.translation?.trim() || null,
      edit.sentence?.trim() || null,
      Date.now(),
      newUid,
    );
    return newUid;
  })();
}
