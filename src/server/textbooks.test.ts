import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { describe, expect, it } from 'vitest';

async function setup() {
  const db = await import('../core/db.ts');
  db.migrate();
  const { createApp } = await import('./app.ts');
  const app = createApp();
  // biome-ignore lint/suspicious/noExplicitAny: tests assert on the shape the API returned
  const json = async (res: Response) => ({ status: res.status, body: (await res.json()) as any });
  const start = (name: string, size: number) =>
    app.request('/api/textbooks', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name, size }),
    });
  const part = (id: string, offset: number, data: Uint8Array) =>
    app.request(`/api/textbooks/${id}/parts?offset=${offset}`, { method: 'PUT', body: data });
  const finish = (id: string) => app.request(`/api/textbooks/${id}/finish`, { method: 'POST' });
  return { db, app, json, start, part, finish };
}

/** Page 2 is blank and page 4 holds only a page number, like the scan of a page. */
async function textbookPdf(): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  pdf.addPage().drawText('Unite 1 Bonjour tout le monde', { x: 50, y: 700, font, size: 14 });
  pdf.addPage();
  pdf.addPage().drawText('Page trois: je vais au cafe', { x: 50, y: 700, font, size: 14 });
  pdf.addPage().drawText('4', { x: 300, y: 30, font, size: 10 });
  return pdf.save();
}

describe('textbooks API', () => {
  it('takes a PDF in parts and keeps the text of every page', async () => {
    const { json, start, part, finish, app, db } = await setup();
    const pdf = await textbookPdf();
    const started = await json(await start('Édito A1.pdf', pdf.byteLength));
    expect(started.status).toBe(201);
    expect(started.body).toMatchObject({ status: 'uploading', received: 0, page_count: null });
    const id = started.body.id;

    const third = Math.floor(pdf.byteLength / 3);
    const cut = [0, third, 2 * third, pdf.byteLength];
    for (let i = 0; i < cut.length - 1; i++) {
      const sent = await json(await part(id, cut[i] ?? 0, pdf.slice(cut[i], cut[i + 1])));
      expect(sent.status).toBe(200);
      expect(sent.body.received).toBe(cut[i + 1]);
    }

    const done = await json(await finish(id));
    expect(done.status).toBe(200);
    expect(done.body).toMatchObject({
      name: 'Édito A1.pdf',
      status: 'ready',
      page_count: 4,
      pages_without_text: [2, 4],
    });
    expect((await json(await app.request(`/api/textbooks/${id}`))).body).toEqual(done.body);
    expect(existsSync(join(process.cwd(), 'data/textbooks', `${id}.pdf`))).toBe(true);
    expect(
      db
        .getDb()
        .prepare('SELECT n, text, has_text FROM textbook_pages WHERE textbook_id = ? ORDER BY n')
        .all(id),
    ).toEqual([
      { n: 1, text: 'Unite 1 Bonjour tout le monde', has_text: 1 },
      { n: 2, text: '', has_text: 0 },
      { n: 3, text: 'Page trois: je vais au cafe', has_text: 1 },
      { n: 4, text: '4', has_text: 0 },
    ]);
  });

  it('refuses a part at the wrong offset and says where to resume', async () => {
    const { json, start, part, finish } = await setup();
    const pdf = await textbookPdf();
    const id = (await json(await start('book.pdf', pdf.byteLength))).body.id;
    await part(id, 0, pdf.slice(0, 1000));

    // The connection dropped after the first part and the phone sends it again.
    const repeated = await json(await part(id, 0, pdf.slice(0, 1000)));
    expect(repeated.status).toBe(409);
    expect(repeated.body.textbook.received).toBe(1000);

    const early = await json(await finish(id));
    expect(early.status).toBe(409);
    expect(early.body.error).toBe(`Only 1000 of ${pdf.byteLength} bytes received`);

    await part(id, 1000, pdf.slice(1000));
    expect((await json(await finish(id))).body).toMatchObject({ status: 'ready', page_count: 4 });
    expect((await json(await part(id, pdf.byteLength, new Uint8Array([1])))).status).toBe(409);
  });

  it('refuses parts beyond the announced size', async () => {
    const { json, start, part } = await setup();
    const id = (await json(await start('book.pdf', 10))).body.id;
    const res = await json(await part(id, 0, new Uint8Array(11)));
    expect(res).toEqual({ status: 422, body: { error: 'The parts are larger than the file' } });
  });

  it('rejects a file that is not a PDF before any upload', async () => {
    const { json, start, db } = await setup();
    const before = db.getDb().prepare('SELECT COUNT(*) AS n FROM textbooks').get();
    expect(await json(await start('book.docx', 100))).toEqual({
      status: 422,
      body: { error: 'Only PDF files' },
    });
    expect((await json(await start('book.pdf', 0))).status).toBe(422);
    expect(db.getDb().prepare('SELECT COUNT(*) AS n FROM textbooks').get()).toEqual(before);
  });

  it.each([
    ['not a PDF inside', async () => new TextEncoder().encode('hello, not a pdf at all')],
    ['a truncated PDF', async () => (await textbookPdf()).slice(0, 900)],
  ])('rejects %s and keeps nothing of it', async (_, make) => {
    const { json, start, part, finish, app } = await setup();
    const data = await make();
    const id = (await json(await start('book.pdf', data.byteLength))).body.id;
    await part(id, 0, data);

    const res = await json(await finish(id));
    expect(res.status).toBe(422);
    expect(res.body.error).toMatch(/^Not a PDF or the PDF is damaged: /);
    expect((await app.request(`/api/textbooks/${id}`)).status).toBe(404);
    expect(existsSync(join(process.cwd(), 'data/textbooks', `${id}.pdf`))).toBe(false);
  });
});
