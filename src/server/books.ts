import { Hono } from 'hono';
import type { OcrProvider } from '../adapters/ocr/types.ts';
import { advanceBook, BookError, createBook, currentBook, moveBookCursor } from '../core/books.ts';

export function booksRoutes(ocr: OcrProvider): Hono {
  const app = new Hono();

  app.onError((err, c) => {
    if (err instanceof BookError) return c.json({ error: err.message }, err.status);
    throw err;
  });

  app.get('/current', (c) => {
    const book = currentBook();
    return book ? c.json(book) : c.json({ error: 'No book yet' }, 404);
  });

  // JSON {title, text}, or multipart with title and one or more `file` pages.
  app.post('/', async (c) => {
    if (c.req.header('content-type')?.startsWith('multipart/')) {
      const form = await c.req.parseBody({ all: true }).catch(() => null);
      const raw = form?.file;
      const pages = (Array.isArray(raw) ? raw : [raw]).filter((f) => f instanceof File);
      const files = await Promise.all(
        pages.map(async (f) => ({ name: f.name, data: new Uint8Array(await f.arrayBuffer()) })),
      );
      return c.json(await createBook({ title: String(form?.title ?? ''), files }, ocr), 201);
    }
    const body = await c.req.json().catch(() => null);
    if (typeof body?.title !== 'string') return c.json({ error: 'Invalid book' }, 422);
    return c.json(await createBook({ title: body.title, text: String(body.text ?? '') }, ocr), 201);
  });

  app.post('/:id/advance', (c) => c.json(advanceBook(c.req.param('id'))));

  app.post('/:id/cursor', async (c) => {
    const body = await c.req.json().catch(() => null);
    if (typeof body?.unit !== 'number') return c.json({ error: 'Invalid unit' }, 422);
    return c.json(moveBookCursor(c.req.param('id'), body.unit));
  });

  return app;
}
