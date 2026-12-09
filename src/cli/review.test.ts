import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

// The interactive review merges every candidate it is shown and keeps the pending file.
vi.mock('@inquirer/prompts', () => ({
  select: vi.fn(async () => 'merge'),
  confirm: vi.fn(async () => false),
  editor: vi.fn(),
}));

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
    expect(db.getCardSources(chatUid)).toEqual([]);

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

describe('review merge', () => {
  async function setup(batchId: string, batchBook: string, cardBook: string, cardSource?: string) {
    const db = await import('../core/db.ts');
    const { buildUid } = await import('../core/card.ts');
    const { config } = await import('../lib/config.ts');
    const { reviewCommand } = await import('./review.ts');
    db.migrate();
    const lemma = `mot${batchId.toLowerCase()}`;
    const uid = buildUid(lemma, 'noun');
    db.upsertCard({
      uid,
      lemma,
      lemma_display: lemma,
      pos: 'noun',
      sentence: `Sentence from ${cardBook}.`,
      book: cardBook,
      status: 'pushed',
    });
    if (cardSource) db.addSource(uid, cardSource);
    const source = `${batchBook}, ch. 2`;
    db.createBatch(batchId, '/tmp/page.txt');
    db.addBatchCandidate(batchId, uid);
    mkdirSync(config.pendingDir, { recursive: true });
    const item = {
      uid,
      candidate: candidate(lemma, lemma, 'слово'),
      duplicate: true,
      decision: null,
    };
    writeFileSync(
      join(config.pendingDir, `${batchId}.json`),
      JSON.stringify({
        batch_id: batchId,
        source,
        book: batchBook,
        image: '/tmp/p.txt',
        items: [item],
      }),
    );
    return { db, uid, source, reviewCommand };
  }

  for (const acceptAll of [false, true]) {
    const mode = acceptAll ? 'review --accept-all' : 'interactive merge';

    it(`${mode} keeps the card's own source when the word comes from another book`, async () => {
      const id = `OTHER${+acceptAll}`;
      const { db, uid, source, reviewCommand } = await setup(id, 'Rémi', 'Albert', 'Albert, ch. 1');
      await reviewCommand(id, { acceptAll });
      expect(db.getSources(uid).sort()).toEqual(['Albert, ch. 1', source].sort());
      expect(db.getCardSources(uid)).toEqual(['Albert, ch. 1']);
      expect(db.getCard(uid)?.book).toBe('Albert');
      expect(db.getCard(uid)?.sentence).toBe('Sentence from Albert.');
    });

    it(`${mode} leaves a card without a source without one when the word comes from another book`, async () => {
      const id = `BARE${+acceptAll}`;
      const { db, uid, reviewCommand } = await setup(id, 'Rémi', 'Albert');
      await reviewCommand(id, { acceptAll });
      expect(db.getCardSources(uid)).toEqual([]);
    });

    it(`${mode} adds the source to the card when the word comes from the same book`, async () => {
      const id = `SAME${+acceptAll}`;
      const { db, uid, source, reviewCommand } = await setup(id, 'Rémi', 'Rémi', 'Rémi, ch. 1');
      await reviewCommand(id, { acceptAll });
      expect(db.getCardSources(uid).sort()).toEqual(['Rémi, ch. 1', source].sort());
    });
  }
});
