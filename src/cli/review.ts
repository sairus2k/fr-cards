import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { confirm, editor, select } from '@inquirer/prompts';
import { buildUid, normalizeCandidate } from '../core/card.ts';
import {
  addSource,
  findCardByLemmaPos,
  migrate,
  setBatchCandidateDecision,
  setBatchStatus,
  upsertCard,
} from '../core/db.ts';
import { Candidate } from '../core/schema.ts';
import { config } from '../lib/config.ts';

interface PendingFile {
  batch_id: string;
  source: string | null;
  /** Absent in pending files written before --book existed. */
  book?: string | null;
  image: string;
  items: PendingItem[];
}

interface PendingItem {
  uid: string;
  candidate: Candidate;
  duplicate: boolean;
  decision: 'accept' | 'reject' | 'edit' | 'merge' | null;
}

function pendingPath(batchId: string): string {
  return resolve(config.pendingDir, `${batchId}.json`);
}

function findLatestBatch(): string | null {
  if (!existsSync(config.pendingDir)) return null;
  const files = readdirSync(config.pendingDir)
    .filter((f) => f.endsWith('.json'))
    .sort();
  const last = files[files.length - 1];
  return last ? last.replace(/\.json$/, '') : null;
}

type Decision = 'accept' | 'reject' | 'edit' | 'merge';

function acceptItem(
  data: PendingFile,
  item: PendingItem,
  final: Candidate,
  decision: 'accept' | 'edit',
) {
  const norm = normalizeCandidate(final);
  const uid = buildUid(norm.lemma, norm.pos);
  upsertCard({
    uid,
    lemma: norm.lemma,
    lemma_display: norm.lemma_display,
    pos: norm.pos,
    gender: norm.gender ?? null,
    sentence: norm.sentence ?? null,
    translation: norm.translation ?? null,
    notes: norm.notes ?? null,
    book: data.book ?? null,
    status: 'reviewed',
  });
  if (data.source) addSource(uid, data.source);
  item.decision = decision;
  setBatchCandidateDecision(data.batch_id, item.uid, decision);
}

function mergeItem(data: PendingFile, item: PendingItem) {
  const existing = findCardByLemmaPos(item.candidate.lemma, item.candidate.pos);
  if (existing && data.source) {
    addSource(existing.uid, data.source, existing.book === (data.book ?? null));
    console.log(`Source added to existing card ${existing.uid}.`);
  }
  item.decision = 'merge';
  setBatchCandidateDecision(data.batch_id, item.uid, 'merge');
}

function printTally(tally: Record<Decision, number>) {
  console.log(
    `\nDone — ${tally.accept} accepted, ${tally.edit} edited, ` +
      `${tally.reject} rejected, ${tally.merge} merged.`,
  );
}

export interface ReviewOptions {
  acceptAll?: boolean;
}

export async function reviewCommand(batchId?: string, opts: ReviewOptions = {}): Promise<void> {
  migrate();
  const id = batchId ?? findLatestBatch();
  if (!id) {
    console.log('No pending batches.');
    return;
  }
  const file = pendingPath(id);
  if (!existsSync(file)) {
    console.log(`Batch file not found: ${file}`);
    return;
  }
  const data = JSON.parse(readFileSync(file, 'utf8')) as PendingFile;
  const total = data.items.length;
  const alreadyDone = data.items.filter((i) => i.decision !== null).length;
  const remaining = total - alreadyDone;
  console.log(
    `Reviewing batch ${id} — ${total} candidates from ${data.image}` +
      (alreadyDone ? ` (${alreadyDone} already decided, ${remaining} to go)` : ''),
  );
  const tally = { accept: 0, edit: 0, reject: 0, merge: 0 };
  for (const i of data.items) if (i.decision) tally[i.decision]++;

  if (opts.acceptAll) {
    for (const item of data.items) {
      if (item.decision) continue;
      // Looked up now rather than trusting item.duplicate from ingest time: an earlier
      // item in this same batch may already have created the card.
      const c = normalizeCandidate(item.candidate);
      if (findCardByLemmaPos(c.lemma, c.pos)) {
        mergeItem(data, item);
        tally.merge++;
      } else {
        acceptItem(data, item, c, 'accept');
        tally.accept++;
      }
    }
    writeFileSync(file, JSON.stringify(data, null, 2));
    setBatchStatus(data.batch_id, 'reviewed');
    printTally(tally);
    return;
  }

  let seen = 0;
  for (const item of data.items) {
    if (item.decision && item.decision !== null) continue; // already decided
    seen++;
    const overall = alreadyDone + seen;
    const c = item.candidate;
    console.log(
      `\n──── [${overall}/${total}] · ${seen}/${remaining} this run · ` +
        `✓${tally.accept} ✎${tally.edit} ✗${tally.reject} ⇆${tally.merge} ────`,
    );
    console.log(
      `Lemma:      ${c.lemma_display}  (${c.lemma}, ${c.pos}${c.gender ? `, ${c.gender}` : ''})`,
    );
    if (c.sentence) console.log(`Sentence:   ${c.sentence}`);
    if (c.translation) console.log(`Translation:${c.translation}`);
    if (c.notes) console.log(`Notes:      ${c.notes}`);
    if (item.duplicate) console.log('!! Duplicate of existing card');

    const choice = await select<'accept' | 'reject' | 'edit' | 'merge' | 'quit'>({
      message: 'Decision',
      choices: [
        { value: 'accept' as const, name: 'accept — write to DB as reviewed' },
        { value: 'edit' as const, name: 'edit — open in $EDITOR, then accept' },
        { value: 'reject' as const, name: 'reject — skip' },
        ...(item.duplicate
          ? [{ value: 'merge' as const, name: 'merge — add source to existing card' }]
          : []),
        { value: 'quit' as const, name: 'quit — save progress and exit' },
      ],
    });

    if (choice === 'quit') {
      writeFileSync(file, JSON.stringify(data, null, 2));
      console.log('Progress saved.');
      return;
    }

    let final = c;
    if (choice === 'edit') {
      const edited = await editor({
        message: 'Edit candidate JSON',
        default: JSON.stringify(c, null, 2),
        postfix: '.json',
      });
      try {
        final = Candidate.parse(JSON.parse(edited));
      } catch (err) {
        console.log(`Invalid JSON, skipping: ${(err as Error).message}`);
        continue;
      }
    }

    if (choice === 'reject') {
      item.decision = 'reject';
      setBatchCandidateDecision(data.batch_id, item.uid, 'reject');
      tally.reject++;
      continue;
    }

    if (choice === 'merge') {
      mergeItem(data, item);
      tally.merge++;
      continue;
    }

    const decision = choice === 'edit' ? 'edit' : 'accept';
    acceptItem(data, item, final, decision);
    tally[decision]++;
  }

  writeFileSync(file, JSON.stringify(data, null, 2));
  setBatchStatus(data.batch_id, 'reviewed');

  printTally(tally);

  if (await confirm({ message: 'Delete pending file?', default: false })) {
    const { unlinkSync } = await import('node:fs');
    unlinkSync(file);
  }
}
