-- rechecks counts passed rechecks of a closed aspect; each one doubles the wait for the next.
ALTER TABLE grammar_progress ADD COLUMN rechecks INTEGER NOT NULL DEFAULT 0;
ALTER TABLE grammar_progress ADD COLUMN rechecked_at INTEGER;
ALTER TABLE exercise_sessions ADD COLUMN recheck INTEGER NOT NULL DEFAULT 0;
