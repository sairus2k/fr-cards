import { existsSync, readFileSync, unlinkSync } from 'node:fs';
import { getDb, migrate } from '../core/db.ts';
import { cleanForvoAudio } from '../lib/audio-cleanup.ts';
import { resolveMediaPath, writeCache } from '../lib/cache.ts';

interface ForvoMediaRow {
  card_uid: string;
  path: string;
  hash: string;
  cleaned_at: number | null;
}

export async function cleanAudioCommand(opts: { force?: boolean }): Promise<void> {
  migrate();
  const db = getDb();
  const rows = db
    .prepare(
      "SELECT card_uid, path, hash, cleaned_at FROM media WHERE kind = 'word_audio' AND provider = 'forvo'",
    )
    .all() as ForvoMediaRow[];

  const markCleaned = db.prepare(
    "UPDATE media SET cleaned_at = ? WHERE card_uid = ? AND kind = 'word_audio'",
  );

  // Bridge from previous sidecar-based marker scheme: if a `.cleaned` sidecar
  // exists, the file was already processed — record that in the DB and drop
  // the zero-length sidecar so it doesn't clutter the cache.
  let migratedSidecars = 0;
  for (const row of rows) {
    const marker = `${resolveMediaPath(row.path)}.cleaned`;
    if (existsSync(marker)) {
      if (row.cleaned_at == null) markCleaned.run(Date.now(), row.card_uid);
      unlinkSync(marker);
      migratedSidecars++;
    }
  }
  if (migratedSidecars > 0) {
    console.log(`migrated ${migratedSidecars} sidecar markers into DB`);
    // Refresh rows so cleaned_at reflects the bridged state.
    rows.splice(
      0,
      rows.length,
      ...(db
        .prepare(
          "SELECT card_uid, path, hash, cleaned_at FROM media WHERE kind = 'word_audio' AND provider = 'forvo'",
        )
        .all() as ForvoMediaRow[]),
    );
  }

  let processed = 0;
  let skipped = 0;
  let missing = 0;
  let failed = 0;

  for (const row of rows) {
    const file = resolveMediaPath(row.path);
    if (!existsSync(file)) {
      missing++;
      continue;
    }
    if (!opts.force && row.cleaned_at != null) {
      skipped++;
      continue;
    }
    try {
      const input = readFileSync(file);
      const cleaned = await cleanForvoAudio(input);
      writeCache(file, cleaned);
      markCleaned.run(Date.now(), row.card_uid);
      processed++;
      console.log(`cleaned ${file}`);
    } catch (err) {
      failed++;
      console.error(`failed ${file}: ${(err as Error).message}`);
    }
  }

  console.log(
    `done — processed=${processed} skipped=${skipped} missing=${missing} failed=${failed} total=${rows.length}`,
  );
}
