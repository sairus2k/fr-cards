import sharp from 'sharp';
import { cachePath, writeCache } from '../../lib/cache.js';
import { config } from '../../lib/config.js';
import { sha1 } from '../../lib/hash.js';
import { buildPrompt, type ImageProvider, type ImageRequest, type ImageResult } from './types.js';

interface ReplicatePrediction {
  id: string;
  status: 'starting' | 'processing' | 'succeeded' | 'failed' | 'canceled';
  output?: string | string[] | null;
  error?: string | null;
  urls?: { get: string };
}

const FLUX_MODEL = 'black-forest-labs/flux-schnell';

async function pollPrediction(id: string, token: string): Promise<ReplicatePrediction> {
  const url = `https://api.replicate.com/v1/predictions/${id}`;
  for (let i = 0; i < 60; i++) {
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) throw new Error(`Replicate poll failed: ${res.status}`);
    const body = (await res.json()) as ReplicatePrediction;
    if (body.status === 'succeeded' || body.status === 'failed' || body.status === 'canceled') {
      return body;
    }
    await new Promise((r) => setTimeout(r, 1500));
  }
  throw new Error('Replicate prediction timed out');
}

export const fluxImage: ImageProvider = {
  id: 'flux_schnell',
  async generate(req: ImageRequest): Promise<ImageResult> {
    if (!config.replicateApiToken) {
      throw new Error('REPLICATE_API_TOKEN is not set');
    }
    const prompt = buildPrompt(req);
    const cacheKey = `flux_schnell:${prompt}`;
    const cf = cachePath('images', cacheKey);
    if (cf.hit) return { path: cf.path, provider: 'flux_schnell', hash: cf.hash };

    const start = await fetch(`https://api.replicate.com/v1/models/${FLUX_MODEL}/predictions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.replicateApiToken}`,
        'Content-Type': 'application/json',
        Prefer: 'wait',
      },
      body: JSON.stringify({
        input: {
          prompt,
          aspect_ratio: '1:1',
          num_outputs: 1,
          output_format: 'jpg',
          output_quality: 85,
        },
      }),
    });
    if (!start.ok) {
      throw new Error(`Replicate start failed: ${start.status} ${await start.text()}`);
    }
    let prediction = (await start.json()) as ReplicatePrediction;
    if (prediction.status !== 'succeeded' && prediction.status !== 'failed') {
      prediction = await pollPrediction(prediction.id, config.replicateApiToken);
    }
    if (prediction.status !== 'succeeded' || !prediction.output) {
      throw new Error(`Flux failed: ${prediction.error ?? prediction.status}`);
    }
    const imageUrl = Array.isArray(prediction.output) ? prediction.output[0] : prediction.output;
    if (!imageUrl) throw new Error('Flux returned empty output');

    const dl = await fetch(imageUrl);
    if (!dl.ok) throw new Error(`Image download failed: ${dl.status}`);
    const raw = Buffer.from(await dl.arrayBuffer());
    const compressed = await sharp(raw)
      .resize(400, 400, { fit: 'inside' })
      .jpeg({ quality: 80 })
      .toBuffer();
    writeCache(cf.path, compressed);
    return { path: cf.path, provider: 'flux_schnell', hash: sha1(cacheKey) };
  },
};
