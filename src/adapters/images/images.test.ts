import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { config } from '../../lib/config.ts';
import { fluxImage } from './flux.ts';
import { openaiImage } from './openai.ts';

const saved = {
  mediaDir: config.mediaDir,
  replicateApiToken: config.replicateApiToken,
  openaiApiKey: config.openaiApiKey,
  openaiImageModel: config.openaiImageModel,
};
let tempDir: string;

beforeEach(() => {
  tempDir = mkdtempSync(join(tmpdir(), 'fr-cards-images-test-'));
  config.mediaDir = tempDir;
  config.replicateApiToken = 'test-token';
  config.openaiApiKey = 'test-key';
});

afterEach(() => {
  Object.assign(config, saved);
  vi.unstubAllGlobals();
  rmSync(tempDir, { recursive: true, force: true });
});

function source(width: number, height: number, format: 'jpeg' | 'png', alpha = false) {
  return sharp({
    create: {
      width,
      height,
      channels: alpha ? 4 : 3,
      background: { r: 200, g: 120, b: 40, alpha: alpha ? 0.5 : 1 },
    },
  })
    .toFormat(format)
    .toBuffer();
}

async function stored(path: string) {
  const { format, width, height, channels } = await sharp(readFileSync(path)).metadata();
  return { format, width, height, channels };
}

describe('fluxImage', () => {
  it.each([
    ['square', 1024, 1024, 400, 400],
    ['landscape', 1344, 768, 400, 229],
  ])('stores a %s JPEG download as a JPEG that fits in 400x400', async (_l, w, h, outW, outH) => {
    const jpeg = await source(w, h, 'jpeg');
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(
          Response.json({ id: 'p1', status: 'succeeded', output: ['https://example.test/i.jpg'] }),
        )
        .mockResolvedValueOnce(new Response(jpeg)),
    );
    const result = await fluxImage.generate({ lemma: `chat-${w}x${h}`, pos: 'noun' });
    expect(await stored(result.path)).toEqual({
      format: 'jpeg',
      width: outW,
      height: outH,
      channels: 3,
    });
  });
});

describe('openaiImage', () => {
  it.each([
    ['dall-e-3', false],
    ['gpt-image-1', true],
  ])('stores a %s base64 PNG as a 400x400 JPEG', async (model, alpha) => {
    config.openaiImageModel = model;
    const png = await source(1024, 1024, 'png', alpha);
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(Response.json({ data: [{ b64_json: png.toString('base64') }] })),
    );
    const result = await openaiImage.generate({ lemma: 'chien', pos: 'noun' });
    expect(await stored(result.path)).toEqual({
      format: 'jpeg',
      width: 400,
      height: 400,
      channels: 3,
    });
  });
});
