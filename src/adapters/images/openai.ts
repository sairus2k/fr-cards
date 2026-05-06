import sharp from 'sharp';
import { cachePath, writeCache } from '../../lib/cache.js';
import { config } from '../../lib/config.js';
import { sha1 } from '../../lib/hash.js';
import { buildPrompt, type ImageProvider, type ImageRequest, type ImageResult } from './types.js';

interface ImagesGenResponse {
  data: { url?: string; b64_json?: string }[];
  error?: { message: string };
}

async function loadImageBytes(item: { url?: string; b64_json?: string }): Promise<Buffer> {
  if (item.b64_json) return Buffer.from(item.b64_json, 'base64');
  if (item.url) {
    const dl = await fetch(item.url);
    if (!dl.ok) throw new Error(`Image download failed: ${dl.status}`);
    return Buffer.from(await dl.arrayBuffer());
  }
  throw new Error('OpenAI image response had neither url nor b64_json');
}

export const openaiImage: ImageProvider = {
  id: 'openai',
  async generate(req: ImageRequest): Promise<ImageResult> {
    if (!config.openaiApiKey) {
      throw new Error('OPENAI_API_KEY is not set');
    }
    const model = config.openaiImageModel;
    const prompt = buildPrompt(req);
    const cacheKey = `${model}:${prompt}`;
    const cf = cachePath('images', cacheKey);
    if (cf.hit) return { path: cf.path, provider: model, hash: cf.hash };

    const body: Record<string, unknown> = {
      model,
      prompt,
      n: 1,
      size: '1024x1024',
    };
    if (model === 'dall-e-3') {
      body.quality = 'standard';
      body.response_format = 'b64_json';
    } else if (model === 'gpt-image-1') {
      body.quality = 'low';
    }

    const res = await fetch('https://api.openai.com/v1/images/generations', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.openaiApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      throw new Error(`OpenAI image gen failed: ${res.status} ${await res.text()}`);
    }
    const json = (await res.json()) as ImagesGenResponse;
    const item = json.data?.[0];
    if (!item) throw new Error('OpenAI returned empty image data');

    const raw = await loadImageBytes(item);
    const compressed = await sharp(raw)
      .resize(400, 400, { fit: 'inside' })
      .jpeg({ quality: 80 })
      .toBuffer();
    writeCache(cf.path, compressed);
    return { path: cf.path, provider: model, hash: sha1(cacheKey) };
  },
};
