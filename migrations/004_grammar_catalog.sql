-- Grammar catalog: categories → topics → aspects (one rule or lexical group at one CEFR level).
CREATE TABLE IF NOT EXISTS grammar_categories (
  id    TEXT PRIMARY KEY,
  title TEXT NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS grammar_topics (
  id          TEXT PRIMARY KEY,
  title       TEXT NOT NULL UNIQUE,
  category_id TEXT NOT NULL REFERENCES grammar_categories(id)
);

CREATE TABLE IF NOT EXISTS grammar_aspects (
  id       TEXT PRIMARY KEY,
  title    TEXT NOT NULL,
  topic_id TEXT NOT NULL REFERENCES grammar_topics(id),
  level    TEXT NOT NULL CHECK (level IN ('A1', 'A2', 'B1')),
  kind     TEXT NOT NULL CHECK (kind IN ('rule', 'lexis'))
);

-- An aspect is studied only after all its prerequisites are closed.
CREATE TABLE IF NOT EXISTS grammar_aspect_prerequisites (
  aspect_id       TEXT NOT NULL REFERENCES grammar_aspects(id) ON DELETE CASCADE,
  prerequisite_id TEXT NOT NULL REFERENCES grammar_aspects(id),
  PRIMARY KEY (aspect_id, prerequisite_id)
);
