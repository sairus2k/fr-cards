import { cpSync, existsSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PDFDocument } from 'pdf-lib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ArticleFetcher } from '../adapters/article/types.ts';
import type { OcrProvider } from '../adapters/ocr/types.ts';
import type { Transcriber } from '../adapters/transcribe/types.ts';
import type { Candidate } from '../core/schema.ts';

let tempDir: string;
let prevCwd: string;

beforeAll(() => {
  prevCwd = process.cwd();
  tempDir = realpathSync(mkdtempSync(join(tmpdir(), 'fr-cards-materials-')));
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

interface FakeOcr extends OcrProvider {
  failPages: Set<string>;
  words: Candidate[];
  extractedTexts: string[];
}

function fakeOcr(): FakeOcr {
  const ocr: FakeOcr = {
    id: 'fake',
    failPages: new Set(),
    words: [],
    extractedTexts: [],
    async extract() {
      throw new Error('not used');
    },
    async readText(path) {
      const name = path.split('/').pop() ?? '';
      if (ocr.failPages.has(name)) throw new Error('recognition failed');
      return `text of ${name}`;
    },
    async parseToc() {
      throw new Error('not used');
    },
    async extractFromText(text) {
      ocr.extractedTexts.push(text);
      return ocr.words;
    },
  };
  return ocr;
}

async function setup(
  ocr: OcrProvider = fakeOcr(),
  articles: ArticleFetcher = { fetch: async () => ({ html: '' }) },
  transcriber?: Transcriber,
) {
  const db = await import('../core/db.ts');
  db.migrate();
  const { createApp } = await import('./app.ts');
  const app = createApp({
    ocr,
    grammar: { id: 'fake', extract: async () => [] },
    articles,
    transcriber,
  });
  // Untyped on purpose: tests assert on the shape of whatever the API returned.
  // biome-ignore lint/suspicious/noExplicitAny: see above
  const json = async (res: Response) => ({ status: res.status, body: (await res.json()) as any });
  const post = (path: string, body: unknown) =>
    app.request(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  const upload = (id: string, name: string) => {
    const form = new FormData();
    form.set('file', new File([new Uint8Array([1, 2, 3])], name, { type: 'image/jpeg' }));
    return app.request(`/api/materials/${id}/pages`, { method: 'POST', body: form });
  };
  return { db, app, json, post, upload };
}

const ALL = { cards: true, test: true, grammar: false };

describe('materials API', () => {
  it('stores a pasted text with its source, book unit and options, and extracts only checked work', async () => {
    const ocr = fakeOcr();
    ocr.words = [word('boulangerie', { gender: 'f' }), word('rue', { gender: 'f' })];
    const { json, post, app } = await setup(ocr);

    const created = await json(
      await post('/api/materials', {
        kind: 'text',
        source: 'Édito A1 · Unité 4, p. 58–59',
        text: '  Je vais à la boulangerie.  ',
        options: ALL,
      }),
    );
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({
      kind: 'text',
      book: 'Édito A1',
      book_unit: 'Unité 4',
      text: 'Je vais à la boulangerie.',
      options: ALL,
      status: 'draft',
    });

    const done = await json(await post(`/api/materials/${created.body.id}/process`, {}));
    expect(done.body).toMatchObject({ status: 'processed', new_words: 2, existing_words: 0 });
    expect(ocr.extractedTexts).toEqual(['Je vais à la boulangerie.']);

    const { getCard } = await import('../core/db.ts');
    const { buildUid } = await import('../core/card.ts');
    expect(getCard(buildUid('boulangerie', 'noun'))).toMatchObject({
      status: 'pending',
      book: 'Édito A1',
    });
    const fetched = await json(await app.request(`/api/materials/${created.body.id}`));
    expect(fetched.body.status).toBe('processed');
    expect(fetched.body.pending_cards).toBe(2);
    expect(created.body.pending_cards).toBe(0);
  });

  it('does not extract words when the cards option is off', async () => {
    const ocr = fakeOcr();
    const { json, post } = await setup(ocr);
    const m = await json(
      await post('/api/materials', {
        kind: 'text',
        source: 'Blog',
        text: 'Bonjour',
        options: { cards: false, test: true, grammar: true },
      }),
    );
    const done = await json(await post(`/api/materials/${m.body.id}/process`, {}));
    expect(ocr.extractedTexts).toEqual([]);
    expect(done.body).toMatchObject({
      status: 'processed',
      new_words: null,
      options: { cards: false, test: true, grammar: true },
    });
  });

  it('adds the source to a word already in the database without a second card', async () => {
    const ocr = fakeOcr();
    ocr.words = [word('chat'), word('chien')];
    const { json, post, db } = await setup(ocr);
    const { buildUid } = await import('../core/card.ts');
    db.upsertCard({
      uid: buildUid('chat', 'noun'),
      lemma: 'chat',
      lemma_display: 'le chat',
      pos: 'noun',
      book: 'Old book',
      status: 'pushed',
    });
    db.addSource(buildUid('chat', 'noun'), 'Old book');

    const m = await json(
      await post('/api/materials', {
        kind: 'text',
        source: 'Édito A1 · Unité 2',
        text: 'Le chat et le chien.',
        options: ALL,
      }),
    );
    const done = await json(await post(`/api/materials/${m.body.id}/process`, {}));

    expect(done.body).toMatchObject({ new_words: 1, existing_words: 1 });
    const count = db.getDb().prepare("SELECT count(*) AS n FROM cards WHERE lemma = 'chat'").get();
    expect(count).toEqual({ n: 1 });
    expect(db.getSources(buildUid('chat', 'noun')).sort()).toEqual([
      'Old book',
      'Édito A1 · Unité 2',
    ]);
    // The card's sentence is from Old book, so the new book's source stays off the card.
    expect(db.getCardSources(buildUid('chat', 'noun'))).toEqual(['Old book']);
    // The existing card keeps its status and deck.
    expect(db.getCard(buildUid('chat', 'noun'))).toMatchObject({
      status: 'pushed',
      book: 'Old book',
    });
  });

  it('collects several pages, shows a failed page and retries only that page', async () => {
    const ocr = fakeOcr();
    ocr.failPages.add('2.jpg');
    ocr.words = [word('traverser', { pos: 'verb' })];
    const { json, post, upload, app } = await setup(ocr);
    const m = await json(
      await post('/api/materials', {
        kind: 'photo',
        source: 'Édito A1 · Unité 4, p. 58–59',
        options: ALL,
      }),
    );
    const id = m.body.id;

    expect((await json(await upload(id, 'a.jpg'))).body).toMatchObject({
      n: 1,
      status: 'recognized',
    });
    const failed = await json(await upload(id, 'b.JPG'));
    expect(failed.body).toMatchObject({
      n: 2,
      status: 'failed',
      error: 'recognition failed',
    });
    expect((await json(await upload(id, 'c.pdf'))).body).toMatchObject({ n: 3 });

    const blocked = await json(await post(`/api/materials/${id}/process`, {}));
    expect(blocked.status).toBe(409);

    ocr.failPages.clear();
    const readCalls: string[] = [];
    const original = ocr.readText;
    ocr.readText = (p) => {
      readCalls.push(p.split('/').pop() ?? '');
      return original(p);
    };
    const retried = await json(await post(`/api/materials/${id}/pages/2/retry`, {}));
    expect(retried.body).toMatchObject({ n: 2, status: 'recognized', text: 'text of 2.jpg' });
    expect(readCalls).toEqual(['2.jpg']);

    const done = await json(await post(`/api/materials/${id}/process`, {}));
    expect(done.body).toMatchObject({ status: 'processed', new_words: 1 });
    expect(done.body.text).toBe('text of 1.jpg\n\ntext of 2.jpg\n\ntext of 3.pdf');
    expect(done.body.pages.map((p: { n: number; status: string }) => [p.n, p.status])).toEqual([
      [1, 'recognized'],
      [2, 'recognized'],
      [3, 'recognized'],
    ]);
    expect(existsSync(join(tempDir, 'data/media/materials', id, '1.jpg'))).toBe(true);
    expect((await json(await app.request('/api/materials'))).body.length).toBeGreaterThan(0);
  });

  it('lists each file with its type and, for a PDF, its page count', async () => {
    const { json, post, app, db } = await setup();
    const pdf = await PDFDocument.create();
    for (let i = 0; i < 3; i++) pdf.addPage();
    const send = (id: string, name: string, data: Uint8Array) => {
      const form = new FormData();
      form.set('file', new File([data], name));
      return app.request(`/api/materials/${id}/pages`, { method: 'POST', body: form });
    };
    const m = await json(
      await post('/api/materials', { kind: 'photo', source: 'Unité 0', options: ALL }),
    );
    const id = m.body.id;

    expect((await json(await send(id, 'unit.pdf', await pdf.save()))).body).toMatchObject({
      n: 1,
      file: 'pdf',
      pages: 3,
    });
    expect((await json(await send(id, 'photo.jpg', new Uint8Array([1, 2])))).body).toMatchObject({
      n: 2,
      file: 'image',
      pages: 1,
    });
    // A file pdf-lib cannot read still counts as a PDF; its page count is unknown.
    expect((await json(await send(id, 'broken.pdf', new Uint8Array([1, 2])))).body).toMatchObject({
      n: 3,
      file: 'pdf',
      pages: null,
    });

    // Pages stored before the count existed get it when the server starts.
    db.getDb().prepare('UPDATE material_pages SET page_count = NULL WHERE material_id = ?').run(id);
    const { countStoredPdfPages } = await import('../core/materials.ts');
    expect(await countStoredPdfPages()).toBe(2);
    const read = await json(await app.request(`/api/materials/${id}`));
    expect(
      read.body.pages.map((p: { file: string; pages: number | null }) => [p.file, p.pages]),
    ).toEqual([
      ['pdf', 3],
      ['image', 1],
      ['pdf', null],
    ]);
    expect(
      db
        .getDb()
        .prepare('SELECT page_count FROM material_pages WHERE material_id = ? AND n = 1')
        .get(id),
    ).toEqual({ page_count: 3 });
  });

  it('rejects unsupported files and invalid input', async () => {
    const { json, post, upload } = await setup();
    const m = await json(
      await post('/api/materials', { kind: 'photo', source: 'Book', options: ALL }),
    );
    expect((await json(await upload(m.body.id, 'notes.txt'))).status).toBe(422);
    expect(
      (await json(await post('/api/materials', { kind: 'text', source: 'x', options: ALL })))
        .status,
    ).toBe(422);
    expect((await json(await post('/api/materials/nope/process', {}))).status).toBe(404);
  });

  it('streams the processing stages when asked, and a failure as an error line', async () => {
    const ocr = fakeOcr();
    ocr.words = [word('trottoir', { gender: 'm' })];
    const { json, post, app } = await setup(ocr);
    const stream = (id: string) =>
      app.request(`/api/materials/${id}/process`, {
        method: 'POST',
        headers: { accept: 'application/x-ndjson' },
      });
    const lines = async (res: Response) =>
      (await res.text())
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line));
    const create = async (options: typeof ALL) =>
      (
        await json(
          await post('/api/materials', { kind: 'text', source: 'Blog', text: 'La rue.', options }),
        )
      ).body.id as string;

    const id = await create({ cards: true, test: false, grammar: true });
    const res = await stream(id);
    expect(res.headers.get('content-type')).toContain('application/x-ndjson');
    const events = await lines(res);
    expect(events.slice(0, 2)).toEqual([{ stage: 'grammar' }, { stage: 'words' }]);
    expect(events[2].done).toMatchObject({ id, status: 'processed', new_words: 1 });
    expect(events).toHaveLength(3);

    expect(await lines(await stream(id))).toEqual([{ error: 'Material is already processed' }]);

    ocr.extractFromText = async () => {
      throw new Error('quota');
    };
    const failing = await create({ cards: true, test: false, grammar: false });
    expect(await lines(await stream(failing))).toEqual([
      { stage: 'words' },
      { error: 'Word extraction failed: quota' },
    ]);
  });

  it('changes the source and options of a draft, and not once it is processed', async () => {
    const { json, post, app, upload } = await setup();
    const patch = async (id: string, body: unknown) =>
      json(
        await app.request(`/api/materials/${id}`, {
          method: 'PATCH',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        }),
      );
    const m = await json(
      await post('/api/materials', { kind: 'photo', source: 'scan', options: ALL }),
    );
    const id = m.body.id;
    await upload(id, 'a.jpg');

    const changed = await patch(id, {
      source: ' Édito A1 · Unité 1, p. 17 ',
      options: { cards: false, test: true, grammar: true },
    });
    expect(changed.status).toBe(200);
    expect(changed.body).toMatchObject({
      source: 'Édito A1 · Unité 1, p. 17',
      book: 'Édito A1',
      book_unit: 'Unité 1',
      options: { cards: false, test: true, grammar: true },
      status: 'draft',
    });
    expect(changed.body.pages).toHaveLength(1);

    expect((await patch(id, { source: ' ', options: ALL })).status).toBe(422);
    expect((await patch(id, { source: 'x' })).status).toBe(422);
    expect((await patch('nope', { source: 'x', options: ALL })).status).toBe(404);

    await post(`/api/materials/${id}/process`, {});
    expect((await patch(id, { source: 'Other', options: ALL })).status).toBe(409);
  });

  it('changes the text of a text draft, and refuses text for a photo draft', async () => {
    const { json, post, app } = await setup();
    const patch = async (id: string, body: unknown) =>
      json(
        await app.request(`/api/materials/${id}`, {
          method: 'PATCH',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        }),
      );
    const text = await json(
      await post('/api/materials', { kind: 'text', source: 'Blog', text: 'Avant.', options: ALL }),
    );
    const changed = await patch(text.body.id, { source: 'Blog', options: ALL, text: ' Après. ' });
    expect(changed.body).toMatchObject({ text: 'Après.', status: 'draft' });
    expect((await patch(text.body.id, { source: 'Blog', options: ALL, text: ' ' })).status).toBe(
      422,
    );

    const photo = await json(
      await post('/api/materials', { kind: 'photo', source: 'Scan', options: ALL }),
    );
    expect((await patch(photo.body.id, { source: 'Scan', options: ALL, text: 'x' })).status).toBe(
      422,
    );
  });

  it('deletes a draft with its pages and files, but not a processed material', async () => {
    const { json, post, app, upload, db } = await setup();
    const del = (id: string) => app.request(`/api/materials/${id}`, { method: 'DELETE' });
    const m = await json(
      await post('/api/materials', { kind: 'photo', source: 'Brouillon', options: ALL }),
    );
    const id = m.body.id;
    await upload(id, 'a.jpg');
    const dir = join(tempDir, 'data/media/materials', id);
    expect(existsSync(join(dir, '1.jpg'))).toBe(true);

    expect((await del(id)).status).toBe(204);
    expect((await json(await app.request(`/api/materials/${id}`))).status).toBe(404);
    expect(
      db.getDb().prepare('SELECT count(*) AS n FROM material_pages WHERE material_id = ?').get(id),
    ).toEqual({ n: 0 });
    expect(existsSync(dir)).toBe(false);
    expect((await del(id)).status).toBe(404);

    const done = await json(
      await post('/api/materials', { kind: 'text', source: 'Fait', text: 'Salut.', options: ALL }),
    );
    await post(`/api/materials/${done.body.id}/process`, {});
    expect((await del(done.body.id)).status).toBe(409);
    expect((await json(await app.request(`/api/materials/${done.body.id}`))).status).toBe(200);
  });

  it('prefills the source from the latest material', async () => {
    const { json, post, app } = await setup();
    await post('/api/materials', {
      kind: 'text',
      source: 'Édito A1 · Unité 9',
      text: 'Salut',
      options: ALL,
    });
    expect((await json(await app.request('/api/materials/defaults'))).body).toEqual({
      source: 'Édito A1 · Unité 9',
    });
  });

  describe('link', () => {
    const page = (body: string, head = '<title>Le pain — Le Monde</title>') =>
      `<html><head>${head}<script>var x = "<p>nope</p>";</script></head><body><nav><p>Menu</p></nav>${body}<footer><p>Contact</p></footer></body></html>`;
    const ARTICLE =
      '<article><h1>Le pain</h1><p>Chaque matin, Marie va &agrave; la boulangerie&nbsp;: elle ach&egrave;te une baguette.</p><p>&laquo; Bonjour ! &raquo; dit-elle.</p></article>';
    const fetcherOf = (html: string, urls: string[] = []): ArticleFetcher => ({
      fetch: async (url) => {
        urls.push(url);
        return { html };
      },
    });

    it('extracts the main text and the title, and the text then goes through the text pipeline', async () => {
      const ocr = fakeOcr();
      ocr.words = [word('baguette', { gender: 'f' })];
      const urls: string[] = [];
      const { json, post } = await setup(ocr, fetcherOf(page(ARTICLE), urls));

      const res = await json(await post('/api/materials/link', { url: 'https://example.fr/pain' }));
      expect(urls).toEqual(['https://example.fr/pain']);
      expect(res.status).toBe(200);
      expect(res.body.title).toBe('Le pain — Le Monde');
      expect(res.body.text).toContain(
        'Chaque matin, Marie va à la boulangerie : elle achète une baguette.',
      );
      expect(res.body.text).toContain('« Bonjour ! » dit-elle.');
      expect(res.body.text).not.toMatch(/Menu|Contact|nope/);

      const created = await json(
        await post('/api/materials', {
          kind: 'text',
          source: res.body.title,
          text: res.body.text,
          options: ALL,
        }),
      );
      const done = await json(await post(`/api/materials/${created.body.id}/process`, {}));
      expect(done.body).toMatchObject({ source: 'Le pain — Le Monde', new_words: 1 });
      expect(ocr.extractedTexts[0]).toBe(res.body.text);
    });

    it('gives a clear error and creates no material for a page without text', async () => {
      const { json, post, app } = await setup(
        fakeOcr(),
        fetcherOf(page('<div><img src="a.jpg"></div><p>Court.</p>')),
      );
      const before = (await json(await app.request('/api/materials'))).body.length;
      const res = await json(await post('/api/materials/link', { url: 'https://example.fr/vide' }));
      expect(res.status).toBe(422);
      expect(res.body.error).toBe('No article text found on this page');
      expect((await json(await app.request('/api/materials'))).body.length).toBe(before);
    });

    it('rejects invalid links and reports fetch failures', async () => {
      const failing: ArticleFetcher = {
        fetch: async () => {
          throw new Error('The page answered 404');
        },
      };
      const { json, post } = await setup(fakeOcr(), failing);
      expect((await json(await post('/api/materials/link', { url: 'not a url' }))).status).toBe(
        422,
      );
      expect(
        (await json(await post('/api/materials/link', { url: 'file:///etc/passwd' }))).status,
      ).toBe(422);
      const res = await json(await post('/api/materials/link', { url: 'https://example.fr/x' }));
      expect(res.status).toBe(502);
      expect(res.body.error).toBe('Could not load the page: The page answered 404');
    });
  });
  describe('audio', () => {
    const upload = (app: Awaited<ReturnType<typeof setup>>['app'], name: string, bytes = 100) => {
      const form = new FormData();
      form.set('file', new File([new Uint8Array(bytes)], name, { type: 'audio/mpeg' }));
      return app.request('/api/materials/audio', { method: 'POST', body: form });
    };
    const heard: string[] = [];
    const transcriber: Transcriber = {
      transcribe: async (path) => {
        heard.push(path);
        return 'Bonjour, je voudrais une baguette.';
      },
    };

    it('transcribes the upload, and the transcript then goes through the text pipeline', async () => {
      const ocr = fakeOcr();
      ocr.words = [word('voudrais')];
      const { json, post, app } = await setup(ocr, undefined, transcriber);

      const res = await json(await upload(app, 'podcast-12.mp3'));
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ title: 'podcast-12', text: 'Bonjour, je voudrais une baguette.' });
      expect(heard[0]).toMatch(/audio\.mp3$/);
      expect(existsSync(heard[0] ?? '')).toBe(false);

      const created = await json(
        await post('/api/materials', {
          kind: 'text',
          source: res.body.title,
          text: res.body.text,
          options: ALL,
        }),
      );
      expect(created.body.text).toBe('Bonjour, je voudrais une baguette.');
      const done = await json(await post(`/api/materials/${created.body.id}/process`, {}));
      expect(done.body).toMatchObject({ new_words: 1, text: 'Bonjour, je voudrais une baguette.' });
      expect(ocr.extractedTexts.at(-1)).toBe('Bonjour, je voudrais une baguette.');
    });

    it('reports a failed transcription and creates no material', async () => {
      const failing: Transcriber = {
        transcribe: async () => {
          throw new Error('No speech recognized');
        },
      };
      const { json, app } = await setup(fakeOcr(), undefined, failing);
      const before = (await json(await app.request('/api/materials'))).body.length;
      const res = await json(await upload(app, 'silence.mp3'));
      expect(res.status).toBe(502);
      expect(res.body.error).toBe('Transcription failed: No speech recognized');
      expect((await json(await app.request('/api/materials'))).body.length).toBe(before);
    });

    it('fails clearly when no transcriber is configured', async () => {
      const { json, app } = await setup();
      const res = await json(await upload(app, 'a.mp3'));
      expect(res.status).toBe(502);
      expect(res.body.error).toContain('OPENROUTER_API_KEY');
    });

    it('rejects other file types and oversize audio before transcribing', async () => {
      const before = heard.length;
      const { json, app } = await setup(fakeOcr(), undefined, transcriber);
      expect((await json(await upload(app, 'notes.txt'))).status).toBe(422);
      const big = await json(await upload(app, 'long.mp3', 15 * 1024 * 1024 + 1));
      expect(big.status).toBe(422);
      expect(big.body.error).toContain('15 MB');
      expect(heard.length).toBe(before);
      const empty = await json(await app.request('/api/materials/audio', { method: 'POST' }));
      expect(empty.status).toBe(422);
    });
  });
});
