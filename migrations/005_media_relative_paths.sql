-- media.path used to hold absolute paths from the machine that ran enrich. Keep the part
-- from "media/" on, relative to the data directory, so the database works wherever it moves.
UPDATE media
SET path = substr(path, instr(path, '/data/media/') + 6)
WHERE path LIKE '/%/data/media/%';
