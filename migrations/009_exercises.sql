-- A session is one run through an aspect at one level; it ends passed or failed.
CREATE TABLE IF NOT EXISTS exercise_sessions (
  id         TEXT PRIMARY KEY,
  aspect_id  TEXT NOT NULL REFERENCES grammar_aspects(id) ON DELETE CASCADE,
  level      INTEGER NOT NULL CHECK (level BETWEEN 1 AND 3),
  size       INTEGER NOT NULL,
  status     TEXT NOT NULL CHECK (status IN ('active', 'passed', 'failed')),
  correct    INTEGER,
  created_at INTEGER NOT NULL
);

-- sentence holds the gap as "___". key is the normalized full sentence with the answer filled in;
-- it is unique across all sessions, which is what keeps a sentence from being served twice.
CREATE TABLE IF NOT EXISTS exercise_items (
  session_id  TEXT NOT NULL REFERENCES exercise_sessions(id) ON DELETE CASCADE,
  n           INTEGER NOT NULL,
  sentence    TEXT NOT NULL,
  translation TEXT NOT NULL,
  answer      TEXT NOT NULL,
  hint        TEXT,
  words       TEXT NOT NULL,
  key         TEXT NOT NULL UNIQUE,
  given       TEXT,
  correct     INTEGER,
  PRIMARY KEY (session_id, n)
);
