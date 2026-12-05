-- What the LLM found in a material's text. A finding is either mapped to a catalog aspect or,
-- when nothing fits, carries the phrase alone. decision stays NULL until the learner reviews.
CREATE TABLE IF NOT EXISTS grammar_findings (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  material_id TEXT NOT NULL REFERENCES materials(id) ON DELETE CASCADE,
  aspect_id   TEXT REFERENCES grammar_aspects(id) ON DELETE CASCADE,
  phrase      TEXT,
  quote       TEXT NOT NULL,
  page        INTEGER,
  decision    TEXT CHECK (decision IN ('applied', 'skipped')),
  CHECK (aspect_id IS NOT NULL OR phrase IS NOT NULL)
);

-- The materials an aspect was met in. A deferred source belongs to an aspect above the goal:
-- it is remembered but does not open the aspect until the goal is raised.
CREATE TABLE IF NOT EXISTS grammar_aspect_sources (
  aspect_id TEXT NOT NULL REFERENCES grammar_aspects(id) ON DELETE CASCADE,
  source    TEXT NOT NULL,
  deferred  INTEGER NOT NULL CHECK (deferred IN (0, 1)),
  PRIMARY KEY (aspect_id, source)
);
