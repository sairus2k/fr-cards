-- One comprehension test per material, kept apart from exercise sessions so it never
-- touches grammar progress.
CREATE TABLE IF NOT EXISTS comprehension_tests (
  id          TEXT PRIMARY KEY,
  material_id TEXT NOT NULL UNIQUE REFERENCES materials(id) ON DELETE CASCADE,
  size        INTEGER NOT NULL,
  status      TEXT NOT NULL CHECK (status IN ('active', 'done')),
  correct     INTEGER,
  created_at  INTEGER NOT NULL
);

-- options is a JSON array of strings; answer is the index of the right one. quote is the passage
-- of the material's text the question is about, page the photo page it was found on.
CREATE TABLE IF NOT EXISTS comprehension_questions (
  test_id  TEXT NOT NULL REFERENCES comprehension_tests(id) ON DELETE CASCADE,
  n        INTEGER NOT NULL,
  question TEXT NOT NULL,
  options  TEXT NOT NULL,
  answer   INTEGER NOT NULL,
  quote    TEXT NOT NULL,
  page     INTEGER,
  given    INTEGER,
  correct  INTEGER,
  PRIMARY KEY (test_id, n)
);
