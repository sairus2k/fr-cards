import { cpSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { OcrProvider } from '../adapters/ocr/types.ts';

let tempDir: string;
let prevCwd: string;

beforeAll(() => {
  prevCwd = process.cwd();
  tempDir = realpathSync(mkdtempSync(join(tmpdir(), 'fr-cards-topics-')));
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
    return [
      { label: 'Unité 1', title: null, aspects: ['present.base'], unmatched: [] },
      { label: 'Unité 2', title: null, aspects: ['futur.proche'], unmatched: [] },
      { label: 'Unité 3', title: null, aspects: ['imparfait'], unmatched: [] },
    ];
  },
};

async function get() {
  const { createApp } = await import('./app.ts');
  // biome-ignore lint/suspicious/noExplicitAny: tests assert on the shape of whatever the API returned
  return (await (await createApp({ ocr }).request('/api/topics')).json()) as any;
}

describe('topics API', () => {
  it('lists studied and planned topics with states, sources and the goal block', async () => {
    const db = await import('../core/db.ts');
    db.migrate();
    const { seedGrammarCatalog } = await import('../core/grammar.ts');
    seedGrammarCatalog();
    const progress = await import('../core/grammar-progress.ts');
    const { createBook, advanceBook } = await import('../core/books.ts');

    expect((await get()).topics).toEqual([]);
    expect((await get()).goal).toBeNull();

    progress.setGoal({ level: 'A2', exam: 'DELF A2', targetDate: '2099-06-30' });
    const book = await createBook({ title: 'Édito A1', text: 'toc' }, ocr);
    advanceBook(book.id);
    progress.closeAspect('present.base');
    progress.closeAspect('present.progressif');
    progress.setAspectLevel('futur.proche', 2);

    const res = await get();
    expect(res.book).toEqual({ title: 'Édito A1', unit_label: 'Unité 2' });
    expect(res.goal).toMatchObject({
      exam: 'DELF A2',
      level: 'A2',
      target_date: '2099-06-30',
      closed: 2,
      schedule: expect.stringMatching(/on_track|behind/),
    });
    expect(res.goal.total).toBeGreaterThan(2);
    expect(res.goal.neededPerWeek).toBeGreaterThan(0);
    expect(res.recheck).toBeNull();

    // A week and a bit later the closed aspects are due; a pass pushes the banner away.
    const { RECHECK_DELAY_MS } = await import('../core/grammar-recheck.ts');
    const { getTopicsOverview } = await import('../core/topics.ts');
    const due = getTopicsOverview(new Date(Date.now() + RECHECK_DELAY_MS + 1000)).recheck;
    expect(due).toMatchObject({ topic: 'Présent', tasks: 6 });
    expect(['present.base', 'present.progressif']).toContain(due?.aspect_id);

    const by = (title: string) => res.topics.find((t: { title: string }) => t.title === title);
    expect(by('Présent')).toMatchObject({
      status: 'closed',
      closed: 2,
      total: 2,
      levels: 'A1',
      sources: 'Édito A1 · Unité 1',
      opens_in: null,
    });
    expect(by('Futur')).toMatchObject({
      status: 'in_progress',
      status_label: 'В работе',
      closed: 0,
      total: 2,
      levels: 'A1–A2',
      sources: 'Édito A1 · Unité 2',
    });
    expect(by('Futur').aspects.map((a: { id: string; state: unknown }) => [a.id, a.state])).toEqual(
      [
        ['futur.proche', { kind: 'in_progress', level: 2 }],
        ['futur.simple', { kind: 'locked' }],
      ],
    );
    expect(by('Imparfait')).toMatchObject({
      status: 'later',
      status_label: 'Позже',
      opens_in: 'Unité 3',
      sources: null,
    });
    expect(by('Négation')).toBeUndefined();
  });
});
