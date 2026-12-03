import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

let tempDir: string;
let prevCwd: string;

beforeAll(() => {
  prevCwd = process.cwd();
  tempDir = mkdtempSync(join(tmpdir(), 'fr-cards-review-test-'));
  // config resolves data/ and migrations/ against cwd at import time.
  cpSync(join(prevCwd, 'migrations'), join(tempDir, 'migrations'), { recursive: true });
  process.chdir(tempDir);
});

afterAll(() => {
  process.chdir(prevCwd);
  rmSync(tempDir, { recursive: true, force: true });
});

function candidate(lemma: string, display: string, translation: string) {
  return {
    lemma,
    lemma_display: display,
    pos: 'noun' as const,
    gender: 'm' as const,
    sentence: null,
    translation,
    notes: null,
    confidence: 0.9,
  };
}

describe('review --accept-all', () => {
  it('accepts new candidates, merges existing ones and keeps prior decisions', async () => {
    const db = await import('../core/db.ts');
    const { buildUid } = await import('../core/card.ts');
    const { config } = await import('../lib/config.ts');
    const { reviewCommand } = await import('./review.ts');

    db.migrate();
    const chatUid = buildUid('chat', 'noun');
    db.upsertCard({
      uid: chatUid,
      lemma: 'chat',
      lemma_display: 'le chat',
      pos: 'noun',
      gender: 'm',
      translation: 'кот',
      book: 'Earlier book',
      status: 'pushed',
    });

    const batchId = 'BATCH1';
    const source = 'Test book, ch. 1';
    const book = 'Test book';
    db.createBatch(batchId, '/tmp/page.txt');
    const items = [
      { c: candidate('chien', 'le chien', 'собака'), decision: null, duplicate: false },
      { c: candidate('chat', 'le chat', 'котик'), decision: null, duplicate: true },
      { c: candidate('loup', 'le loup', 'волк'), decision: 'reject', duplicate: false },
    ].map(({ c, decision, duplicate }) => {
      const uid = buildUid(c.lemma, c.pos);
      db.addBatchCandidate(batchId, uid);
      return { uid, candidate: c, duplicate, decision };
    });
    mkdirSync(config.pendingDir, { recursive: true });
    const file = join(config.pendingDir, `${batchId}.json`);
    writeFileSync(
      file,
      JSON.stringify({ batch_id: batchId, source, book, image: '/tmp/page.txt', items }),
    );

    await reviewCommand(batchId, { acceptAll: true });

    const chien = db.findCardByLemmaPos('chien', 'noun');
    expect(chien?.status).toBe('reviewed');
    expect(chien?.translation).toBe('собака');
    expect(db.getSources(chien!.uid)).toEqual([source]);
    expect(chien?.book).toBe(book);

    const chat = db.getCard(chatUid);
    expect(chat?.status).toBe('pushed');
    expect(chat?.translation).toBe('кот');
    expect(chat?.book).toBe('Earlier book');
    expect(db.getSources(chatUid)).toEqual([source]);

    expect(db.findCardByLemmaPos('loup', 'noun')).toBeUndefined();

    const saved = JSON.parse(readFileSync(file, 'utf8'));
    expect(saved.items.map((i: { decision: string }) => i.decision)).toEqual([
      'accept',
      'merge',
      'reject',
    ]);

    const raw = db.getDb();
    const decisions = raw
      .prepare('SELECT card_uid, decision FROM batch_candidates WHERE batch_id = ?')
      .all(batchId) as { card_uid: string; decision: string | null }[];
    expect(Object.fromEntries(decisions.map((d) => [d.card_uid, d.decision]))).toEqual({
      [buildUid('chien', 'noun')]: 'accept',
      [chatUid]: 'merge',
      [buildUid('loup', 'noun')]: null,
    });
    const batch = raw.prepare('SELECT status FROM batches WHERE id = ?').get(batchId) as {
      status: string;
    };
    expect(batch.status).toBe('reviewed');
  });
});
