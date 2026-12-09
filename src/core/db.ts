import { mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import Database from 'better-sqlite3';
import { toMediaPath } from '../lib/cache.ts';
import { config } from '../lib/config.ts';
import type { CardRow, CardStatus, MediaKind, MediaRow, PartOfSpeech } from './schema.ts';

let _db: Database.Database | null = null;

export function getDb(): Database.Database {
  if (_db) return _db;
  mkdirSync(dirname(config.dbPath), { recursive: true });
  const db = new Database(config.dbPath);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  _db = db;
  return db;
}

export function migrate(): void {
  const db = getDb();
  db.exec(`CREATE TABLE IF NOT EXISTS _migrations (
    name TEXT PRIMARY KEY,
    applied_at INTEGER NOT NULL
  );`);
  const applied = new Set(
    (db.prepare('SELECT name FROM _migrations').all() as { name: string }[]).map((r) => r.name),
  );
  const files = readdirSync(config.migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();
  const insert = db.prepare('INSERT INTO _migrations (name, applied_at) VALUES (?, ?)');
  for (const file of files) {
    if (applied.has(file)) continue;
    const sql = readFileSync(`${config.migrationsDir}/${file}`, 'utf8');
    db.exec('BEGIN');
    try {
      db.exec(sql);
      insert.run(file, Date.now());
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }
}

export interface UpsertCardInput {
  uid: string;
  lemma: string;
  lemma_display: string;
  pos: PartOfSpeech;
  gender?: 'm' | 'f' | null;
  sentence?: string | null;
  translation?: string | null;
  notes?: string | null;
  book?: string | null;
  status: CardStatus;
}

export function upsertCard(input: UpsertCardInput): void {
  const db = getDb();
  const now = Date.now();
  // book keeps its first value: the note already sits in that book's deck, and a word met
  // again in a later book should not jump decks.
  db.prepare(
    `INSERT INTO cards (uid, lemma, lemma_display, pos, gender, sentence, translation, notes, book, status, created_at, updated_at)
     VALUES (@uid, @lemma, @lemma_display, @pos, @gender, @sentence, @translation, @notes, @book, @status, @now, @now)
     ON CONFLICT(uid) DO UPDATE SET
       lemma_display = excluded.lemma_display,
       gender        = excluded.gender,
       sentence      = COALESCE(excluded.sentence, cards.sentence),
       translation   = COALESCE(excluded.translation, cards.translation),
       notes         = COALESCE(excluded.notes, cards.notes),
       book          = COALESCE(cards.book, excluded.book),
       status        = excluded.status,
       updated_at    = excluded.updated_at`,
  ).run({
    uid: input.uid,
    lemma: input.lemma,
    lemma_display: input.lemma_display,
    pos: input.pos,
    gender: input.gender ?? null,
    sentence: input.sentence ?? null,
    translation: input.translation ?? null,
    notes: input.notes ?? null,
    book: input.book ?? null,
    status: input.status,
    now,
  });
}

export function findCardByLemmaPos(lemma: string, pos: PartOfSpeech): CardRow | undefined {
  const db = getDb();
  return db.prepare('SELECT * FROM cards WHERE lemma = ? AND pos = ?').get(lemma, pos) as
    | CardRow
    | undefined;
}

export function getCard(uid: string): CardRow | undefined {
  const db = getDb();
  return db.prepare('SELECT * FROM cards WHERE uid = ?').get(uid) as CardRow | undefined;
}

export function listByStatus(status: CardStatus): CardRow[] {
  return getDb()
    .prepare('SELECT * FROM cards WHERE status = ? ORDER BY created_at')
    .all(status) as CardRow[];
}

export function setStatus(uid: string, status: CardStatus): void {
  getDb()
    .prepare('UPDATE cards SET status = ?, updated_at = ? WHERE uid = ?')
    .run(status, Date.now(), uid);
}

export function setAnkiNoteId(uid: string, ankiNoteId: number): void {
  getDb()
    .prepare('UPDATE cards SET anki_note_id = ?, updated_at = ? WHERE uid = ?')
    .run(ankiNoteId, Date.now(), uid);
}

export function addSource(uid: string, source: string, onCard = true): void {
  getDb()
    .prepare(
      'INSERT OR IGNORE INTO sources (card_uid, source, added_at, on_card) VALUES (?, ?, ?, ?)',
    )
    .run(uid, source, Date.now(), +onCard);
}

/** Sources for the card's Source field: those merged in from another book are left out. */
export function getCardSources(uid: string): string[] {
  return (
    getDb().prepare('SELECT source FROM sources WHERE card_uid = ? AND on_card = 1').all(uid) as {
      source: string;
    }[]
  ).map((r) => r.source);
}

export function getSources(uid: string): string[] {
  return (
    getDb().prepare('SELECT source FROM sources WHERE card_uid = ?').all(uid) as {
      source: string;
    }[]
  ).map((r) => r.source);
}

export function recordMedia(row: Omit<MediaRow, 'created_at'>): void {
  getDb()
    .prepare(
      `INSERT INTO media (card_uid, kind, hash, path, provider, created_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(card_uid, kind) DO UPDATE SET
         hash = excluded.hash, path = excluded.path, provider = excluded.provider`,
    )
    .run(row.card_uid, row.kind, row.hash, toMediaPath(row.path), row.provider, Date.now());
}

export function getMedia(uid: string): MediaRow[] {
  return getDb().prepare('SELECT * FROM media WHERE card_uid = ?').all(uid) as MediaRow[];
}

export function getMediaByKind(uid: string, kind: MediaKind): MediaRow | undefined {
  return getDb().prepare('SELECT * FROM media WHERE card_uid = ? AND kind = ?').get(uid, kind) as
    | MediaRow
    | undefined;
}

export function counts(): Record<CardStatus, number> {
  const rows = getDb().prepare('SELECT status, COUNT(*) as n FROM cards GROUP BY status').all() as {
    status: CardStatus;
    n: number;
  }[];
  const out: Record<CardStatus, number> = {
    pending: 0,
    reviewed: 0,
    enriched: 0,
    pushed: 0,
  };
  for (const r of rows) out[r.status] = r.n;
  return out;
}

export interface MediaCoverage {
  totalCards: number;
  cardsWithSentence: number;
  wordAudio: number;
  sentenceAudio: number;
  image: number;
  fullyEnriched: number;
}

export function mediaCoverage(): MediaCoverage {
  const db = getDb();
  const total = (db.prepare('SELECT COUNT(*) as n FROM cards').get() as { n: number }).n;
  const withSentence = (
    db
      .prepare("SELECT COUNT(*) as n FROM cards WHERE sentence IS NOT NULL AND sentence <> ''")
      .get() as {
      n: number;
    }
  ).n;
  const byKind = db
    .prepare('SELECT kind, COUNT(DISTINCT card_uid) as n FROM media GROUP BY kind')
    .all() as { kind: MediaKind; n: number }[];
  const map: Record<MediaKind, number> = { word_audio: 0, sentence_audio: 0, image: 0 };
  for (const r of byKind) map[r.kind] = r.n;

  // Fully enriched = cards that have word_audio, image, and (sentence_audio if they have a sentence).
  const full = (
    db
      .prepare(
        `SELECT COUNT(*) as n FROM cards c
         WHERE EXISTS (SELECT 1 FROM media m WHERE m.card_uid = c.uid AND m.kind = 'word_audio')
           AND EXISTS (SELECT 1 FROM media m WHERE m.card_uid = c.uid AND m.kind = 'image')
           AND (
             c.sentence IS NULL OR c.sentence = ''
             OR EXISTS (SELECT 1 FROM media m WHERE m.card_uid = c.uid AND m.kind = 'sentence_audio')
           )`,
      )
      .get() as { n: number }
  ).n;

  return {
    totalCards: total,
    cardsWithSentence: withSentence,
    wordAudio: map.word_audio,
    sentenceAudio: map.sentence_audio,
    image: map.image,
    fullyEnriched: full,
  };
}

export function createBatch(id: string, source: string): void {
  getDb()
    .prepare('INSERT INTO batches (id, source, ingested_at, status) VALUES (?, ?, ?, ?)')
    .run(id, source, Date.now(), 'pending');
}

export function setBatchStatus(id: string, status: 'pending' | 'reviewed' | 'discarded'): void {
  getDb().prepare('UPDATE batches SET status = ? WHERE id = ?').run(status, id);
}

export function addBatchCandidate(batchId: string, cardUid: string): void {
  getDb()
    .prepare('INSERT OR IGNORE INTO batch_candidates (batch_id, card_uid) VALUES (?, ?)')
    .run(batchId, cardUid);
}

export function setBatchCandidateDecision(
  batchId: string,
  cardUid: string,
  decision: 'accept' | 'reject' | 'edit' | 'merge',
): void {
  getDb()
    .prepare('UPDATE batch_candidates SET decision = ? WHERE batch_id = ? AND card_uid = ?')
    .run(decision, batchId, cardUid);
}
