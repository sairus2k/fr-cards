import { cpSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { GrammarExtractor } from '../adapters/grammar/types.ts';
import type { OcrProvider } from '../adapters/ocr/types.ts';
import type { TocUnit } from '../core/schema.ts';

let tempDir: string;
let prevCwd: string;

beforeAll(() => {
  prevCwd = process.cwd();
  tempDir = realpathSync(mkdtempSync(join(tmpdir(), 'fr-cards-books-')));
  cpSync(join(prevCwd, 'migrations'), join(tempDir, 'migrations'), { recursive: true });
  process.chdir(tempDir);
});

afterAll(() => {
  process.chdir(prevCwd);
  rmSync(tempDir, { recursive: true, force: true });
});

const TOC: TocUnit[] = [
  { label: 'Unité 1', title: 'Bonjour !', aspects: ['present.base'], unmatched: [] },
  { label: 'Unité 2', title: null, aspects: ['futur.proche'], unmatched: ['les onomatopées'] },
  { label: 'Unité 3', title: 'Mon quotidien', aspects: ['pc.base', 'made.up'], unmatched: [] },
  { label: 'Unité 4', title: 'Ma ville', aspects: ['imparfait'], unmatched: [] },
  { label: 'Unité 5', title: 'Mes goûts', aspects: ['imparfait', 'futur.simple'], unmatched: [] },
];

function fakeOcr(units: TocUnit[] = TOC) {
  const seen: { tocText: string[] } = { tocText: [] };
  const ocr: OcrProvider = {
    id: 'fake',
    async extract() {
      throw new Error('not used');
    },
    async readText(path) {
      return `page ${path.split('/').pop()}`;
    },
    async extractFromText() {
      return [];
    },
    async parseToc(text) {
      seen.tocText.push(text);
      return units;
    },
  };
  return { ocr, seen };
}

async function setup() {
  const db = await import('../core/db.ts');
  db.migrate();
  const { seedGrammarCatalog } = await import('../core/grammar.ts');
  seedGrammarCatalog();
  const { createApp } = await import('./app.ts');
  const fake = fakeOcr();
  const grammar: GrammarExtractor = {
    id: 'fake',
    async extract() {
      return [{ aspect_id: 'present.base', quote: 'Nous habitons ici.' }];
    },
  };
  const app = createApp({ ocr: fake.ocr, grammar });
  // biome-ignore lint/suspicious/noExplicitAny: tests assert on the shape of whatever the API returned
  const json = async (res: Response) => ({ status: res.status, body: (await res.json()) as any });
  const post = (path: string, body: unknown) =>
    app.request(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  return { db, app, json, post, fake };
}

describe('books API', () => {
  it('creates ordered units with planned aspects from a text table of contents', async () => {
    const { json, post, fake } = await setup();
    const res = await json(await post('/api/books', { title: 'Édito A1', text: ' 1 Bonjour ' }));
    expect(res.status).toBe(201);
    expect(fake.seen.tocText).toEqual(['1 Bonjour']);
    expect(res.body.units.map((u: { label: string }) => u.label)).toEqual(TOC.map((u) => u.label));
    expect(res.body.units[0]).toMatchObject({
      n: 1,
      title: 'Bonjour !',
      aspects: [{ id: 'present.base', title: 'Verbes réguliers et usuels' }],
    });
    expect(res.body.current_unit).toBe(1);
  });

  it('reports planned grammar that fits no catalog aspect, including invented ids', async () => {
    const { json, post } = await setup();
    const res = await json(await post('/api/books', { title: 'Reported', text: 'toc' }));
    expect(res.body.units[1].unmatched).toEqual(['les onomatopées']);
    expect(res.body.units[2].unmatched).toEqual(['made.up']);
    expect(res.body.units[2].aspects.map((a: { id: string }) => a.id)).toEqual(['pc.base']);
  });

  it('reads a photographed table of contents page by page', async () => {
    const { app, json, fake } = await setup();
    const form = new FormData();
    form.set('title', 'Photo book');
    form.append('file', new File([new Uint8Array([1])], 'a.jpg'));
    form.append('file', new File([new Uint8Array([2])], 'b.png'));
    const res = await json(await app.request('/api/books', { method: 'POST', body: form }));
    expect(res.status).toBe(201);
    expect(fake.seen.tocText.at(-1)).toBe('page 0.jpg\n\npage 1.png');
  });

  it('rejects a missing title, an empty contents and a duplicate title', async () => {
    const { json, post } = await setup();
    expect((await json(await post('/api/books', { title: ' ', text: 'x' }))).status).toBe(422);
    expect((await json(await post('/api/books', { title: 'Empty', text: ' ' }))).status).toBe(422);
    await post('/api/books', { title: 'Dup', text: 'x' });
    expect((await json(await post('/api/books', { title: 'Dup', text: 'x' }))).status).toBe(409);
  });

  it('moves the cursor to the next unit and stops at the last one', async () => {
    const { json, post } = await setup();
    const book = (await json(await post('/api/books', { title: 'Cursor', text: 'x' }))).body;
    let res = await json(await post(`/api/books/${book.id}/advance`, {}));
    expect(res.body.current_unit).toBe(2);
    expect(res.body.units.map((u: { state: string }) => u.state)).toEqual([
      'past',
      'current',
      'future',
      'future',
      'future',
    ]);
    for (let i = 0; i < 3; i++) res = await json(await post(`/api/books/${book.id}/advance`, {}));
    expect(res.body.current_unit).toBe(5);
    expect((await json(await post(`/api/books/${book.id}/advance`, {}))).status).toBe(409);
  });

  it('moves the cursor to any unit, back included, but not outside the book', async () => {
    const { json, post } = await setup();
    const book = (await json(await post('/api/books', { title: 'Jump', text: 'x' }))).body;
    const move = async (unit: unknown) =>
      json(await post(`/api/books/${book.id}/cursor`, { unit }));

    let res = await move(4);
    expect(res.body.current_unit).toBe(4);
    res = await move(2);
    expect(res.status).toBe(200);
    expect(res.body.units.map((u: { state: string }) => u.state)).toEqual([
      'past',
      'current',
      'future',
      'future',
      'future',
    ]);
    for (const bad of [0, 6, 2.5, '3']) expect((await move(bad)).status).toBe(422);
    expect((await move(1)).body.current_unit).toBe(1);
    expect((await json(await post('/api/books/nope/cursor', { unit: 1 }))).status).toBe(404);
  });

  it('marks a past unit as passed or counts its aspects that are not closed', async () => {
    const { json, post, db } = await setup();
    const { closeAspect } = await import('../core/grammar-progress.ts');
    const { setGoal } = await import('../core/grammar-progress.ts');
    setGoal({ level: 'A2', exam: 'DELF A2', targetDate: '2030-01-01' });
    const book = (await json(await post('/api/books', { title: 'Past', text: 'x' }))).body;
    for (let i = 0; i < 3; i++) await post(`/api/books/${book.id}/advance`, {});
    closeAspect('present.base');
    const res = await json(
      await (await import('./app.ts')).createApp().request('/api/books/current'),
    );
    const units = res.body.units;
    expect(units[0]).toMatchObject({ state: 'past', unclosed: 0 });
    expect(units[1]).toMatchObject({ state: 'past', unclosed: 1 });
    expect(units[2]).toMatchObject({ state: 'past', unclosed: 1 });
    expect(units[3].unclosed).toBeUndefined();
    db.getDb().prepare('DELETE FROM grammar_progress').run();
  });

  it('counts waiting words, tests and grammar materials of the current unit only', async () => {
    const { app, json, post, db } = await setup();
    const { buildUid } = await import('../core/card.ts');
    const book = (await json(await post('/api/books', { title: 'Counts', text: 'x' }))).body;
    const addWord = (lemma: string, source: string, status = 'pending') => {
      const uid = buildUid(lemma, 'noun');
      db.upsertCard({
        uid,
        lemma,
        lemma_display: lemma,
        pos: 'noun',
        gender: null,
        sentence: null,
        translation: null,
        notes: null,
        book: 'Counts',
        status: status as 'pending',
      });
      db.addSource(uid, source);
    };
    addWord('rue', 'Counts · Unité 1, p. 8');
    addWord('gare', 'Counts · Unité 1');
    addWord('maison', 'Counts · Unité 2, p. 20');
    addWord('banque', 'Counts · Unité 1, p. 9', 'accepted');
    addWord('parc', 'Counts · Unité 10');
    const material = async (source: string, options: object) => {
      const m = (
        await json(await post('/api/materials', { kind: 'text', source, text: 't', options }))
      ).body;
      await post(`/api/materials/${m.id}/process`, {});
    };
    await material('Counts · Unité 1, p. 8', { cards: false, test: true, grammar: true });
    await material('Counts · Unité 1', { cards: false, test: true, grammar: false });
    await material('Counts · Unité 2', { cards: false, test: true, grammar: true });

    const first = await json(await post(`/api/books/${book.id}/advance`, {}));
    expect(first.body.units[1].pending).toEqual({
      words: 1,
      grammar_topics: 1,
      grammar_material: expect.any(String),
      tests: 1,
      test_material: expect.any(String),
    });
    expect(first.body.units[0].pending).toBeUndefined();
    expect(first.body.units[2].pending).toBeUndefined();

    // A finished test no longer waits.
    db.getDb()
      .prepare(
        `INSERT INTO comprehension_tests (id, material_id, size, status, correct, created_at)
         VALUES ('t1', ?, 6, 'done', 5, 1)`,
      )
      .run(first.body.units[1].pending.test_material);
    const second = await json(await app.request(`/api/books/current`));
    expect(second.body.units[1].pending).toMatchObject({ tests: 0, test_material: null });
  });

  it('reports aspects planned only for a future unit as later, with the unit where they open', async () => {
    const { json, post } = await setup();
    const book = (await json(await post('/api/books', { title: 'Later', text: 'x' }))).body;
    // imparfait is planned in Unité 4 and 5; futur.simple only in 5; present.base is in the current unit.
    expect(book.later).toEqual(
      expect.arrayContaining([
        { aspect_id: 'imparfait', unit_n: 4, unit_label: 'Unité 4' },
        { aspect_id: 'futur.simple', unit_n: 5, unit_label: 'Unité 5' },
      ]),
    );
    expect(book.later.map((l: { aspect_id: string }) => l.aspect_id)).not.toContain('present.base');
    const moved = await json(await post(`/api/books/${book.id}/advance`, {}));
    await post(`/api/books/${book.id}/advance`, {});
    const atFour = await json(await post(`/api/books/${book.id}/advance`, {}));
    expect(moved.body.later.map((l: { aspect_id: string }) => l.aspect_id)).toContain('imparfait');
    expect(atFour.body.later).toEqual([
      { aspect_id: 'futur.simple', unit_n: 5, unit_label: 'Unité 5' },
    ]);
  });

  it('creates no cards, topics or progress for any unit', async () => {
    const { json, post, db } = await setup();
    const count = (t: string) =>
      (db.getDb().prepare(`SELECT COUNT(*) AS n FROM ${t}`).get() as { n: number }).n;
    const before = [count('cards'), count('grammar_progress'), count('materials')];
    await post('/api/books', { title: 'Nothing', text: 'x' });
    expect([count('cards'), count('grammar_progress'), count('materials')]).toEqual(before);
    expect((await json(await post('/api/books', { title: 'Nothing2', text: 'x' }))).status).toBe(
      201,
    );
  });

  it('prefills the material source from the cursor', async () => {
    const { app, json, post } = await setup();
    const book = (await json(await post('/api/books', { title: 'Prefill', text: 'x' }))).body;
    await post(`/api/books/${book.id}/advance`, {});
    const res = await json(await app.request('/api/materials/defaults'));
    expect(res.body).toEqual({ source: 'Prefill · Unité 2' });
  });
});
