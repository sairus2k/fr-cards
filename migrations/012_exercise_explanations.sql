-- The explanation of a finished session's mistakes, kept so a reload does not pay for the LLM again.
-- causes is JSON: [{title, explanation, examples, items: [n, ...]}].
CREATE TABLE IF NOT EXISTS exercise_explanations (
  session_id TEXT PRIMARY KEY REFERENCES exercise_sessions(id) ON DELETE CASCADE,
  causes     TEXT NOT NULL
);
