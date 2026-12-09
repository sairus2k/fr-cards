import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { extname, resolve } from 'node:path';
import { ulid } from 'ulid';
import { llmProviders } from '../adapters/llm/index.ts';
import { buildUid, normalizeCandidate } from '../core/card.ts';
import { addBatchCandidate, createBatch, findCardByLemmaPos, migrate } from '../core/db.ts';
import { config } from '../lib/config.ts';

export interface IngestOptions {
  source?: string;
  book?: string;
}

export async function ingestCommand(filePath: string, opts: IngestOptions): Promise<void> {
  migrate();
  mkdirSync(config.pendingDir, { recursive: true });

  const absFile = resolve(filePath);
  const batchId = ulid();
  createBatch(batchId, absFile);

  console.log(`Batch ${batchId}: extracting candidates from ${absFile}...`);
  const { ocr } = llmProviders();
  // A .txt file goes to the text prompt: the image prompt would misdescribe it, and
  // OpenRouter cannot attach it as an image at all.
  const raw =
    extname(absFile).toLowerCase() === '.txt'
      ? await ocr.extractFromText(readFileSync(absFile, 'utf8'))
      : await ocr.extract(absFile, { source: opts.source });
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
    // Still named `image` so that pending files written before text input keep loading.
    image: absFile,
    items,
  };

  const file = resolve(config.pendingDir, `${batchId}.json`);
  writeFileSync(file, JSON.stringify(out, null, 2));
  console.log(`Wrote ${items.length} candidates to ${file}`);
  console.log(`Run \`fr-cards review ${batchId}\` to triage.`);
}
