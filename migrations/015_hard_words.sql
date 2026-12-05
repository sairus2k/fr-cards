-- One row per word picked as the hard word of the week. A card with a row already has its hint,
-- so it is never picked again. pushed_at stays NULL until the hint reached the card in Anki.
CREATE TABLE IF NOT EXISTS hard_words (
  card_uid  TEXT PRIMARY KEY REFERENCES cards(uid) ON DELETE CASCADE,
  lapses    INTEGER NOT NULL,
  hint      TEXT NOT NULL,
  chosen_at INTEGER NOT NULL,
  pushed_at INTEGER
);
