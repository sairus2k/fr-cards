-- The learning goal: a single row, so every screen reads the same target.
CREATE TABLE IF NOT EXISTS grammar_goal (
  id          INTEGER PRIMARY KEY CHECK (id = 1),
  level       TEXT NOT NULL CHECK (level IN ('A1', 'A2', 'B1')),
  exam        TEXT NOT NULL,
  target_date TEXT NOT NULL
);

-- A row exists once an aspect is started; closed_at is set when its last level is passed.
CREATE TABLE IF NOT EXISTS grammar_progress (
  aspect_id TEXT PRIMARY KEY REFERENCES grammar_aspects(id) ON DELETE CASCADE,
  level     INTEGER NOT NULL CHECK (level BETWEEN 1 AND 3),
  closed_at INTEGER
);
