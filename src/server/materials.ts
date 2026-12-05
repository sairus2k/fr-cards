import { Hono } from 'hono';
import { z } from 'zod';
import type { ArticleFetcher } from '../adapters/article/types.ts';
import type { GrammarExtractor } from '../adapters/grammar/types.ts';
import type { OcrProvider } from '../adapters/ocr/types.ts';
import type { Transcriber } from '../adapters/transcribe/types.ts';
import {
  addPage,
  createMaterial,
  defaultSource,
  getMaterial,
  listMaterials,
  MaterialError,
  processMaterial,
  readLink,
  retryPage,
  transcribeAudio,
} from '../core/materials.ts';

const CreateBody = z.object({
  kind: z.enum(['text', 'photo']),
  source: z.string(),
  text: z.string().optional(),
  options: z.object({ cards: z.boolean(), test: z.boolean(), grammar: z.boolean() }),
});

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

  app.post('/:id/process', async (c) =>
    c.json(await processMaterial(c.req.param('id'), ocr, grammar)),
  );

  return app;
}
