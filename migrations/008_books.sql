-- A textbook sets the order of grammar topics. Its plan comes from the table of contents;
-- current_unit is the cursor: only units up to it have cards and topics.
CREATE TABLE IF NOT EXISTS books (
  id           TEXT PRIMARY KEY,
  title        TEXT NOT NULL UNIQUE,
  current_unit INTEGER NOT NULL DEFAULT 1,
  created_at   INTEGER NOT NULL
);

-- label is how materials name the unit ("Unité 4"), so a source "Book · Unité 4" finds it.
-- unmatched is a JSON array of planned grammar that fits no catalog aspect.
CREATE TABLE IF NOT EXISTS book_units (
  book_id   TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  n         INTEGER NOT NULL,
  label     TEXT NOT NULL,
  title     TEXT,
  unmatched TEXT NOT NULL DEFAULT '[]',
  PRIMARY KEY (book_id, n)
);

CREATE TABLE IF NOT EXISTS book_unit_aspects (
  book_id   TEXT NOT NULL,
  unit_n    INTEGER NOT NULL,
  aspect_id TEXT NOT NULL REFERENCES grammar_aspects(id),
  PRIMARY KEY (book_id, unit_n, aspect_id),
  FOREIGN KEY (book_id, unit_n) REFERENCES book_units(book_id, n) ON DELETE CASCADE
);
