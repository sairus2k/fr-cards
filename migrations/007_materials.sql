-- A material is one pasted text or a set of photographed pages that new words are taken from.
-- The three want_* flags are the options chosen on the Add screen; only checked ones run.
CREATE TABLE IF NOT EXISTS materials (
  id             TEXT PRIMARY KEY,
  kind           TEXT NOT NULL CHECK (kind IN ('text', 'photo')),
  source         TEXT NOT NULL,
  book           TEXT,
  book_unit      TEXT,
  text           TEXT,
  want_cards     INTEGER NOT NULL CHECK (want_cards IN (0, 1)),
  want_test      INTEGER NOT NULL CHECK (want_test IN (0, 1)),
  want_grammar   INTEGER NOT NULL CHECK (want_grammar IN (0, 1)),
  status         TEXT NOT NULL CHECK (status IN ('draft', 'processed')),
  new_words      INTEGER,
  existing_words INTEGER,
  created_at     INTEGER NOT NULL,
  processed_at   INTEGER
);

CREATE TABLE IF NOT EXISTS material_pages (
  material_id TEXT NOT NULL REFERENCES materials(id) ON DELETE CASCADE,
  n           INTEGER NOT NULL,
  path        TEXT NOT NULL,
  status      TEXT NOT NULL CHECK (status IN ('recognized', 'failed')),
  text        TEXT,
  error       TEXT,
  PRIMARY KEY (material_id, n)
);
