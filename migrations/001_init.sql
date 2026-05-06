-- Initial schema for fr-cards
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS cards (
  uid           TEXT PRIMARY KEY,
  lemma         TEXT NOT NULL,
  lemma_display TEXT NOT NULL,
  pos           TEXT NOT NULL,
  gender        TEXT,
  sentence      TEXT,
  translation   TEXT,
  notes         TEXT,
  status        TEXT NOT NULL,
  anki_note_id  INTEGER,
  created_at    INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL,
  UNIQUE(lemma, pos)
);

CREATE INDEX IF NOT EXISTS idx_cards_status ON cards(status);

CREATE TABLE IF NOT EXISTS sources (
  card_uid    TEXT NOT NULL,
  source      TEXT NOT NULL,
  added_at    INTEGER NOT NULL,
  PRIMARY KEY (card_uid, source),
  FOREIGN KEY (card_uid) REFERENCES cards(uid) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS media (
  card_uid    TEXT NOT NULL,
  kind        TEXT NOT NULL,
  hash        TEXT NOT NULL,
  path        TEXT NOT NULL,
  provider    TEXT NOT NULL,
  created_at  INTEGER NOT NULL,
  PRIMARY KEY (card_uid, kind),
  FOREIGN KEY (card_uid) REFERENCES cards(uid) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS batches (
  id          TEXT PRIMARY KEY,
  source      TEXT NOT NULL,
  ingested_at INTEGER NOT NULL,
  status      TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS batch_candidates (
  batch_id    TEXT NOT NULL,
  card_uid    TEXT NOT NULL,
  decision    TEXT,
  PRIMARY KEY (batch_id, card_uid),
  FOREIGN KEY (batch_id) REFERENCES batches(id) ON DELETE CASCADE
);
