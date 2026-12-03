-- Book a card was first seen in; picks its Anki subdeck. NULL means the base deck.
ALTER TABLE cards ADD COLUMN book TEXT;
