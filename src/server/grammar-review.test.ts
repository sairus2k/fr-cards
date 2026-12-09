import { cpSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parseFindings } from '../adapters/grammar/claude-code.ts';
import type { GrammarExtractor } from '../adapters/grammar/types.ts';
import type { OcrProvider } from '../adapters/ocr/types.ts';

let tempDir: string;
let prevCwd: string;
const fixture = join(import.meta.dirname, '../adapters/grammar/fixtures/response.txt');

beforeAll(() => {
  prevCwd = process.cwd();
  tempDir = realpathSync(mkdtempSync(join(tmpdir(), 'fr-cards-grammar-review-')));
  cpSync(join(prevCwd, 'migrations'), join(tempDir, 'migrations'), { recursive: true });
  process.chdir(tempDir);
});

afterAll(() => {
  process.chdir(prevCwd);
  rmSync(tempDir, { recursive: true, force: true });
});

const ocr: OcrProvider = {
  id: 'fake',
  async extract() {
    throw new Error('not used');
  },
  async readText() {
    return '';
  },
  async extractFromText() {
    return [];
  },
  async parseToc() {
    return [{ label: 'Unité 1', title: null, aspects: ['present.base'], unmatched: [] }];
  },
};

const seen: { catalogIds: string[] } = { catalogIds: [] };
const grammar: GrammarExtractor = {
  id: 'fake',
  async extract(req) {
    seen.catalogIds = req.catalog.map((a) => a.id);
    return parseFindings(readFileSync(fixture, 'utf8'));
  },
};

async function setup() {
  const db = await import('../core/db.ts');
  db.migrate();
  const { seedGrammarCatalog } = await import('../core/grammar.ts');
  seedGrammarCatalog();
  // One database serves the whole file; every test starts from an empty trainer.
  for (const table of [
    'materials',
    'books',
    'grammar_progress',
    'grammar_aspect_sources',
    'cards',
  ]) {
    db.getDb().prepare(`DELETE FROM ${table}`).run();
  }
  db.getDb().prepare("DELETE FROM grammar_aspects WHERE id LIKE 'custom.%'").run();
  const { setGoal } = await import('../core/grammar-progress.ts');
  setGoal({ level: 'A2', exam: 'DELF A2', targetDate: '2099-06-30' });
  const { createApp } = await import('./app.ts');
  const app = createApp({ ocr, grammar });
  // biome-ignore lint/suspicious/noExplicitAny: tests assert on the shape of whatever the API returned
  const json = async (res: Response) => ({ status: res.status, body: (await res.json()) as any });
  const post = (path: string, body: unknown) =>
    app.request(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  const material = async (source: string, grammarOption = true) => {
    const m = (
      await json(
        await post('/api/materials', {
          kind: 'text',
          source,
          text: 'Je ne mange pas de viande.',
          options: { cards: false, test: false, grammar: grammarOption },
        }),
      )
    ).body;
    const processed = await json(await post(`/api/materials/${m.id}/process`, {}));
    return processed.body;
  };
  const review = async (id: string) =>
    (await json(await app.request(`/api/grammar-review?material=${id}`))).body;
  const count = (table: string, where = '1') =>
    (db.getDb().prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE ${where}`).get() as { n: number })
      .n;
  return { app, db, json, post, material, review, count };
}

const byAspect = (
  items: { aspect: { id: string } | null; id: number; group: string }[],
  id: string,
) => items.find((i) => i.aspect?.id === id);

describe('grammar review', () => {
  it('maps findings to catalog ids with quote and page and sorts them into the five groups', async () => {
    const { material, review, post } = await setup();
    // present.base is already known: it is studied.
    const { setAspectLevel } = await import('../core/grammar-progress.ts');
    setAspectLevel('present.base', 1);
    const m = await material('Édito A1 · Unité 4, p. 58–59');
    expect(seen.catalogIds).toContain('negation.a1');
    expect(m.pending_grammar).toBe(6);

    const { items } = await review(m.id);
    const group = (id: string) => byAspect(items, id)?.group;
    expect(group('negation.a1')).toBe('new_topic');
    expect(group('partitifs')).toBe('new_topic');
    expect(group('present.base')).toBe('known');
    expect(group('pc.accord-cod')).toBe('above_goal');
    expect(byAspect(items, 'negation.a1')).toMatchObject({
      quote: 'Je ne mange pas de viande.',
      page: 2,
      aspect: { topic: 'Négation', level: 'A1' },
    });
    // The made-up id is not in the catalog, so it joins the phrase finding.
    const missing = items.filter((i: { group: string }) => i.group === 'not_in_catalog');
    expect(missing.map((i: { phrase: string }) => i.phrase)).toEqual([
      'Nombres ordinaux',
      'Les onomatopées',
    ]);
    expect(items.map((i: { group: string }) => i.group)).toEqual([
      'new_topic',
      'new_topic',
      'known',
      'above_goal',
      'not_in_catalog',
      'not_in_catalog',
    ]);
    expect((await post('/api/grammar-review/nope/apply', { items: [] })).status).toBe(404);
  });

  it('opens a new topic, defers above goal, keeps a known status and applies only checked items', async () => {
    const { material, review, post, json, count, db } = await setup();
    const { setAspectLevel, loadProgress } = await import('../core/grammar-progress.ts');
    setAspectLevel('present.base', 2);
    const m = await material('Édito A1 · Unité 4, p. 60');
    const { items } = await review(m.id);
    const id = (a: string) => byAspect(items, a)?.id as number;

    const res = await json(
      await post(`/api/grammar-review/${m.id}/apply`, {
        items: [{ id: id('partitifs') }, { id: id('present.base') }, { id: id('pc.accord-cod') }],
      }),
    );
    expect(res.status).toBe(200);
    expect(res.body.items).toEqual([]);

    const sources = db
      .getDb()
      .prepare('SELECT aspect_id, deferred FROM grammar_aspect_sources ORDER BY aspect_id')
      .all();
    expect(sources).toEqual([
      { aspect_id: 'partitifs', deferred: 0 },
      { aspect_id: 'pc.accord-cod', deferred: 1 },
      { aspect_id: 'present.base', deferred: 0 },
    ]);
    // Known aspect keeps its status; the deferred one is not opened; unchecked ones are skipped.
    expect(loadProgress().get('present.base')).toMatchObject({ level: 2, closedAt: null });
    expect(loadProgress().has('pc.accord-cod')).toBe(false);
    expect(count('grammar_findings', "decision = 'skipped'")).toBe(3);

    const overview = (
      await json(
        await (await import('./app.ts')).createApp({ ocr, grammar }).request('/api/topics'),
      )
    ).body;
    const titles = overview.topics.map((t: { title: string }) => t.title);
    expect(titles).toContain('Articles');
    expect(titles).not.toContain('Négation');
  });

  it('classifies a second aspect of an opened topic as a new aspect', async () => {
    const { material, review, post } = await setup();
    const first = await material('Édito A1 · Unité 4, p. 61');
    const items = (await review(first.id)).items;
    await post(`/api/grammar-review/${first.id}/apply`, {
      items: [{ id: byAspect(items, 'negation.a1')?.id }],
    });
    const second = await material('Édito A1 · Unité 4, p. 62');
    const next = (await review(second.id)).items;
    expect(byAspect(next, 'negation.a1')?.group).toBe('known');
    const { setGoal } = await import('../core/grammar-progress.ts');
    setGoal({ level: 'B1', exam: 'DELF B1', targetDate: '2099-06-30' });
    const raised = (await review(second.id)).items;
    expect(byAspect(raised, 'pc.accord-cod')?.group).not.toBe('above_goal');
  });

  it('creates a topic or hands a phrase to word cards for a finding not in the catalog', async () => {
    const { material, review, post, json, count, db } = await setup();
    const m = await material('Édito A1 · Unité 5, p. 70');
    const { items } = await review(m.id);
    const ordinals = items.find((i: { phrase: string }) => i.phrase === 'Nombres ordinaux').id;
    const sounds = items.find((i: { phrase: string }) => i.phrase === 'Les onomatopées').id;

    const bare = await json(
      await post(`/api/grammar-review/${m.id}/apply`, { items: [{ id: ordinals }] }),
    );
    expect(bare.status).toBe(422);

    const res = await json(
      await post(`/api/grammar-review/${m.id}/apply`, {
        items: [
          { id: ordinals, action: 'topic' },
          { id: sounds, action: 'lexis' },
        ],
      }),
    );
    expect(res.status).toBe(200);
    expect(
      db
        .getDb()
        .prepare("SELECT topic_id FROM grammar_aspects WHERE id = 'custom.nombres-ordinaux'")
        .get(),
    ).toEqual({ topic_id: 'nombres-ordinaux' });
    const card = db
      .getDb()
      .prepare("SELECT lemma, pos, status, sentence FROM cards WHERE lemma = 'les onomatopées'")
      .get();
    expect(card).toEqual({
      lemma: 'les onomatopées',
      pos: 'phrase',
      status: 'pending',
      sentence: 'Boum ! Le ballon est tombé.',
    });
    expect(count('material_cards', `material_id = '${m.id}' AND decision IS NULL`)).toBe(1);
    const hub = (
      await json(
        await (await import('./app.ts'))
          .createApp({ ocr, grammar })
          .request(`/api/materials/${m.id}`),
      )
    ).body;
    expect(hub.pending_cards).toBe(1);
    expect(hub.pending_grammar).toBe(0);
  });

  it('keeps a phrase card from another book off the card source when it is met again', async () => {
    const { material, review, post, json, db } = await setup();
    const { buildUid } = await import('../core/card.ts');
    const uid = buildUid('les onomatopées', 'phrase');
    db.upsertCard({
      uid,
      lemma: 'les onomatopées',
      lemma_display: 'Les onomatopées',
      pos: 'phrase',
      book: 'Old book',
      status: 'pushed',
    });
    const m = await material('Édito A1 · Unité 5, p. 72');
    const { items } = await review(m.id);
    const sounds = items.find((i: { phrase: string }) => i.phrase === 'Les onomatopées').id;

    const res = await post(`/api/grammar-review/${m.id}/apply`, {
      items: [{ id: sounds, action: 'lexis' }],
    });
    expect((await json(res)).status).toBe(200);
    expect(db.getSources(uid)).toEqual(['Édito A1 · Unité 5, p. 72']);
    expect(db.getCardSources(uid)).toEqual([]);
  });

  it('is atomic: a failing item leaves nothing applied', async () => {
    const { material, review, post, count } = await setup();
    const m = await material('Édito A1 · Unité 5, p. 71');
    const { items } = await review(m.id);
    const ok = byAspect(items, 'partitifs')?.id;
    const phrase = items.find((i: { phrase: string }) => i.phrase === 'Nombres ordinaux').id;
    const before = count('grammar_aspect_sources');
    const res = await post(`/api/grammar-review/${m.id}/apply`, {
      items: [{ id: ok }, { id: phrase }],
    });
    expect(res.status).toBe(422);
    expect(count('grammar_aspect_sources')).toBe(before);
    expect(count('grammar_findings', `material_id = '${m.id}' AND decision IS NULL`)).toBe(6);
  });

  it('extracts nothing when the grammar option is off', async () => {
    const { material } = await setup();
    const m = await material('Édito A1 · Unité 6', false);
    expect(m.pending_grammar).toBe(0);
  });

  it('counts findings waiting in the current unit and points at their material', async () => {
    const { material, post, json } = await setup();
    const book = (await json(await post('/api/books', { title: 'Counted', text: 'x' }))).body;
    const m = await material('Counted · Unité 1, p. 5');
    const current = (
      await json(
        await (await import('./app.ts')).createApp({ ocr, grammar }).request('/api/books/current'),
      )
    ).body;
    expect(book.id).toBe(current.id);
    expect(current.units[0].pending).toMatchObject({ grammar_topics: 6, grammar_material: m.id });
  });
});
