-- A textbook PDF uploaded once, in parts, and kept with the text of every page.
-- Not tied to a book: a new book is built from it, an existing one gets it attached later.
CREATE TABLE IF NOT EXISTS textbooks (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  path        TEXT NOT NULL,     -- relative to the data dir
  size        INTEGER NOT NULL,  -- bytes announced when the upload started
  received    INTEGER NOT NULL DEFAULT 0,
  status      TEXT NOT NULL CHECK (status IN ('uploading', 'ready')),
  page_count  INTEGER,
  created_at  INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS textbook_pages (
  textbook_id TEXT NOT NULL REFERENCES textbooks(id) ON DELETE CASCADE,
  n           INTEGER NOT NULL,  -- 1-based page number in the PDF
  text        TEXT NOT NULL,
  -- 0 for a page with (almost) no text layer, such as a scan: it needs recognizing another way.
  has_text    INTEGER NOT NULL,
  PRIMARY KEY (textbook_id, n)
);
