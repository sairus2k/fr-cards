-- 0 for a source merged in from another book: the card keeps its first book's sentence, so
-- that source is kept for the record but not shown in the card's Source field.
ALTER TABLE sources ADD COLUMN on_card INTEGER NOT NULL DEFAULT 1;
