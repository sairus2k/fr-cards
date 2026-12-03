import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ulid } from 'ulid';
import { claudeCodeOcr } from '../adapters/ocr/claude-code.ts';
import { buildUid, normalizeCandidate } from '../core/card.ts';
import {
  addBatchCandidate,
  createBatch,
  findCardByLemmaPos,
  migrate,
} from '../core/db.ts';
import { config } from '../lib/config.ts';

export interface IngestOptions {
  source?: string;
  book?: string;
}

export async function ingestCommand(imagePath: string, opts: IngestOptions): Promise<void> {
  migrate();
  mkdirSync(config.pendingDir, { recursive: true });

  const absImage = resolve(imagePath);
  const batchId = ulid();
  createBatch(batchId, absImage);

  console.log(`Batch ${batchId}: extracting candidates from ${absImage}...`);
  const raw = await claudeCodeOcr.extract(absImage, { source: opts.source });
  console.log(`  ${raw.length} raw candidates`);

  const items = raw.map((c) => {
    const norm = normalizeCandidate(c);
    const uid = buildUid(norm.lemma, norm.pos);
    const existing = findCardByLemmaPos(norm.lemma, norm.pos);
    addBatchCandidate(batchId, uid);
    return {
      uid,
      candidate: norm,
      duplicate: !!existing,
      decision: null as null | 'accept' | 'reject' | 'edit' | 'merge',
    };
  });

  const out = {
    batch_id: batchId,
    source: opts.source ?? null,
    book: opts.book ?? null,
    image: absImage,
    items,
  };

  const file = resolve(config.pendingDir, `${batchId}.json`);
  writeFileSync(file, JSON.stringify(out, null, 2));
  console.log(`Wrote ${items.length} candidates to ${file}`);
  console.log(`Run \`fr-cards review ${batchId}\` to triage.`);
}
