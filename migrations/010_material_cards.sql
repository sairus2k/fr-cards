-- Links a material to the candidate cards it produced, in extraction order, so the review
-- queue can resume. `existing` words were already in the database; they only get a source.
CREATE TABLE IF NOT EXISTS material_cards (
  material_id TEXT NOT NULL REFERENCES materials(id) ON DELETE CASCADE,
  card_uid    TEXT NOT NULL,
  position    INTEGER NOT NULL,
  existing    INTEGER NOT NULL CHECK (existing IN (0, 1)),
  decision    TEXT CHECK (decision IN ('accept', 'merge', 'skip')),
  PRIMARY KEY (material_id, card_uid)
);

-- Materials processed before this table existed: their pending cards still wait for review.
INSERT OR IGNORE INTO material_cards (material_id, card_uid, position, existing, decision)
SELECT m.id, c.uid, ROW_NUMBER() OVER (PARTITION BY m.id ORDER BY c.created_at, c.uid), 0, NULL
FROM materials m
JOIN sources s ON s.source = m.source
JOIN cards c ON c.uid = s.card_uid
WHERE m.status = 'processed' AND m.want_cards = 1 AND c.status = 'pending';
