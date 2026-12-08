import { Hono } from 'hono';
import { stream } from 'hono/streaming';
import { z } from 'zod';
import type { ArticleFetcher } from '../adapters/article/types.ts';
import type { GrammarExtractor } from '../adapters/grammar/types.ts';
import type { OcrProvider } from '../adapters/ocr/types.ts';
import type { Transcriber } from '../adapters/transcribe/types.ts';
import {
  addPage,
  createMaterial,
  defaultSource,
  deleteDraft,
  getMaterial,
  listMaterials,
  MaterialError,
  processMaterial,
  readLink,
  retryPage,
  transcribeAudio,
  updateDraft,
} from '../core/materials.ts';

const Options = z.object({ cards: z.boolean(), test: z.boolean(), grammar: z.boolean() });

const CreateBody = z.object({
  kind: z.enum(['text', 'photo']),
  source: z.string(),
  text: z.string().optional(),
  options: Options,
});

const DraftBody = z.object({ source: z.string(), options: Options, text: z.string().optional() });

export function materialsRoutes(
  ocr: OcrProvider,
  grammar: GrammarExtractor,
  articles: ArticleFetcher,
  transcriber: Transcriber,
): Hono {
  const app = new Hono();

  app.onError((err, c) => {
    if (err instanceof MaterialError) return c.json({ error: err.message }, err.status);
    throw err;
  });

  app.get('/', (c) => c.json(listMaterials()));
  app.get('/defaults', (c) => c.json({ source: defaultSource() }));
  app.get('/:id', (c) => c.json(getMaterial(c.req.param('id'))));

  app.post('/link', async (c) => {
    const body = z.object({ url: z.string() }).safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: 'Invalid link' }, 422);
    return c.json(await readLink(body.data.url, articles));
  });

  app.post('/audio', async (c) => {
    const form = await c.req.parseBody().catch(() => null);
    const file = form?.file;
    if (!(file instanceof File)) return c.json({ error: 'file is required' }, 422);
    return c.json(await transcribeAudio(file, transcriber));
  });

  app.post('/', async (c) => {
    const body = CreateBody.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: 'Invalid material' }, 422);
    return c.json(createMaterial(body.data), 201);
  });

  app.patch('/:id', async (c) => {
    const body = DraftBody.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: 'Invalid material' }, 422);
    return c.json(updateDraft(c.req.param('id'), body.data));
  });

  app.delete('/:id', (c) => {
    deleteDraft(c.req.param('id'));
    return c.body(null, 204);
  });

  app.post('/:id/pages', async (c) => {
    const form = await c.req.parseBody().catch(() => null);
    const file = form?.file;
    if (!(file instanceof File)) return c.json({ error: 'file is required' }, 422);
    const page = await addPage(
      c.req.param('id'),
      { name: file.name, data: new Uint8Array(await file.arrayBuffer()) },
      ocr,
    );
    return c.json(page, 201);
  });

  app.post('/:id/pages/:n/retry', async (c) =>
    c.json(await retryPage(c.req.param('id'), Number(c.req.param('n')), ocr)),
  );

  // Processing takes a while; a client that asks for ndjson gets each stage as it starts.
  app.post('/:id/process', async (c) => {
    const id = c.req.param('id');
    if (!c.req.header('accept')?.includes('application/x-ndjson')) {
      return c.json(await processMaterial(id, ocr, grammar));
    }
    c.header('content-type', 'application/x-ndjson');
    c.header('cache-control', 'no-cache');
    // Keeps nginx-style reverse proxies from holding the lines back until the end.
    c.header('x-accel-buffering', 'no');
    return stream(c, async (out) => {
      const send = (event: object) => out.write(`${JSON.stringify(event)}\n`);
      try {
        const material = await processMaterial(id, ocr, grammar, (stage) => void send({ stage }));
        await send({ done: material });
      } catch (err) {
        if (!(err instanceof MaterialError)) console.error(err);
        await send({ error: err instanceof MaterialError ? err.message : 'Processing failed' });
      }
    });
  });

  return app;
}
