import { cpSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { OcrProvider } from '../adapters/ocr/types.ts';
import type { Candidate } from '../core/schema.ts';

let tempDir: string;
let prevCwd: string;

beforeAll(() => {
  prevCwd = process.cwd();
  tempDir = realpathSync(mkdtempSync(join(tmpdir(), 'fr-cards-review-')));
  cpSync(join(prevCwd, 'migrations'), join(tempDir, 'migrations'), { recursive: true });
  process.chdir(tempDir);
});

afterAll(() => {
  process.chdir(prevCwd);
  rmSync(tempDir, { recursive: true, force: true });
});

const word = (lemma: string, over: Partial<Candidate> = {}): Candidate => ({
  lemma,
  lemma_display: lemma,
  pos: 'noun',
  ...over,
});

async function setup(words: Candidate[]) {
  const db = await import('../core/db.ts');
  db.migrate();
  // One database for the whole file: start every test from an empty queue.
  db.getDb().exec('DELETE FROM materials; DELETE FROM cards;');
  const ocr: OcrProvider = {
    id: 'fake',
    extract: async () => [],
    readText: async () => 'page text',
    parseToc: async () => [],
    extractFromText: async () => words,
  };
  const finalized: string[][] = [];
  const { createApp } = await import('./app.ts');
  const app = createApp({
    ocr,
    review: {
      finalize: async (uids) => {
        finalized.push(uids);
      },
      wordAudio: async () => join(tempDir, 'missing.mp3'),
    },
  });
  // biome-ignore lint/suspicious/noExplicitAny: tests assert on the shape of whatever came back
  const json = async (res: Response) => ({ status: res.status, body: (await res.json()) as any });
  const post = (path: string, body: unknown = {}) =>
    app.request(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  const patch = (path: string, body: unknown) =>
    app.request(path, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  const material = async (source: string) => {
    const created = await json(
      await post('/api/materials', {
        kind: 'text',
        source,
        text: 'J’achète du pain à la boulangerie.',
        options: { cards: true, test: false, grammar: false },
      }),
    );
    await post(`/api/materials/${created.body.id}/process`);
    return created.body.id as string;
  };
  return { db, app, json, post, patch, material, finalized };
}

describe('card review API', () => {
  it('shows position, the current card with its deck and the upcoming words', async () => {
    const { app, json, material } = await setup([
      word('boulangerie', {
        lemma_display: 'la boulangerie',
        gender: 'f',
        sentence: 'J’achète du pain à la boulangerie.',
        translation: 'булочная',
      }),
      word('traverser', { pos: 'verb' }),
      word('à côté de', { pos: 'phrase' }),
    ]);
    const id = await material('Édito A1 · Unité 4, p. 58–59');
    const queue = await json(await app.request('/api/review'));
    expect(queue.body).toMatchObject({
      material: { id, source: 'Édito A1 · Unité 4, p. 58–59' },
      position: 1,
      total: 3,
      remaining: 2,
      current: {
        lemma_display: 'la boulangerie',
        pos: 'noun',
        gender: 'f',
        translation: 'булочная',
        deck: expect.stringMatching(/::Édito A1$/),
        existing: false,
      },
    });
    expect(queue.body.upcoming.map((u: { lemma_display: string }) => u.lemma_display)).toEqual([
      'traverser',
      'à côté de',
    ]);
  });

  it('accepting makes the card reviewed and hands it to finalize; position advances and survives a reload', async () => {
    const { app, json, post, material, finalized, db } = await setup([
      word('porte'),
      word('fenetre'),
    ]);
    const id = await material('Livre A · Unité 1');
    const first = (await json(await app.request('/api/review'))).body.current.uid;
    const after = await json(await post(`/api/review/${id}/${first}/accept`));
    expect(after.body.position).toBe(2);
    expect(after.body.current.lemma_display).toBe('fenetre');
    expect(db.getCard(first)?.status).toBe('reviewed');
    expect(finalized).toEqual([[first]]);
    // A fresh request is a resumed session: it starts at the first undecided card.
    expect((await json(await app.request('/api/review'))).body.position).toBe(2);
  });

  it('skipping drops a new word, and it can be extracted again later', async () => {
    const { app, json, post, material, db } = await setup([word('lune')]);
    const id = await material('Livre B · Unité 1');
    const uid = (await json(await app.request('/api/review'))).body.current.uid;
    const after = await json(await post(`/api/review/${id}/${uid}/skip`));
    expect(after.body.current).toBeNull();
    expect(db.getCard(uid)).toBeUndefined();
  });

  it('editing changes lemma, translation and example, and moves the card to its new uid', async () => {
    const { app, json, patch, post, material, db } = await setup([
      word('boulangeri', { gender: 'f', sentence: 'old' }),
    ]);
    const id = await material('Livre C · Unité 1');
    const uid = (await json(await app.request('/api/review'))).body.current.uid;
    const edited = await json(
      await patch(`/api/review/${id}/${uid}`, {
        lemma_display: 'la boulangerie',
        translation: ' булочная ',
        sentence: 'Elle va à la boulangerie.',
      }),
    );
    expect(edited.body.current).toMatchObject({
      lemma_display: 'la boulangerie',
      translation: 'булочная',
      sentence: 'Elle va à la boulangerie.',
    });
    expect(edited.body.current.uid).not.toBe(uid);
    expect(db.getCard(uid)).toBeUndefined();
    expect(db.getSources(edited.body.current.uid)).toEqual(['Livre C · Unité 1']);
    expect(db.getCard(edited.body.current.uid)).toMatchObject({ lemma: 'boulangerie' });
    const accepted = await json(await post(`/api/review/${id}/${edited.body.current.uid}/accept`));
    expect(accepted.body.current).toBeNull();
  });

  it('accept-all merges words already in the database and accepts the new ones, like review --accept-all', async () => {
    const { app, json, post, material, finalized, db } = await setup([word('chat'), word('chien')]);
    await material('Livre D · Unité 1');
    // Both words are already known when the second material is processed: it only adds sources.
    const second = await material('Livre D · Unité 2');
    const queue = await json(await app.request('/api/review'));
    expect(queue.body.material.source).toBe('Livre D · Unité 1');
    // The older material is reviewed first.
    const first = queue.body.material.id as string;
    await post(`/api/review/${first}/accept-all`);
    expect(finalized.at(-1)).toHaveLength(2);

    const next = await json(await app.request('/api/review'));
    expect(next.body.material.id).toBe(second);
    expect(next.body.current.existing).toBe(true);
    const all = await json(await post(`/api/review/${second}/accept-all`));
    expect(all.body.material).toBeNull();
    expect(finalized).toHaveLength(1);
    expect(db.getSources(next.body.current.uid)).toContain('Livre D · Unité 2');
  });

  it('does not hand a word to finalize before it is accepted', async () => {
    const { app, material, finalized } = await setup([word('arbre')]);
    await material('Livre E · Unité 1');
    await app.request('/api/review');
    expect(finalized).toEqual([]);
  });
});
