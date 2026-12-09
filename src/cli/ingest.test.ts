import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

const ocr = vi.hoisted(() => ({
  extract: vi.fn(async () => [{ lemma: 'chat', lemma_display: 'le chat', pos: 'noun' }]),
  extractFromText: vi.fn(async () => [
    { lemma: 'chien', lemma_display: 'le chien', pos: 'noun', gender: 'm' },
  ]),
}));
vi.mock('../adapters/llm/index.ts', () => ({ llmProviders: () => ({ ocr }) }));

let tempDir: string;
let prevCwd: string;

beforeAll(() => {
  prevCwd = process.cwd();
  tempDir = mkdtempSync(join(tmpdir(), 'fr-cards-ingest-test-'));
  // config resolves data/ and migrations/ against cwd at import time.
  cpSync(join(prevCwd, 'migrations'), join(tempDir, 'migrations'), { recursive: true });
  process.chdir(tempDir);
});

afterAll(() => {
  process.chdir(prevCwd);
  rmSync(tempDir, { recursive: true, force: true });
});

describe('ingest', () => {
  it('sends a .txt file to the text prompt and writes a batch that review opens', async () => {
    const db = await import('../core/db.ts');
    const { ingestCommand } = await import('./ingest.ts');
    const { reviewCommand } = await import('./review.ts');
    const page = join(tempDir, 'chapter-1.TXT');
    writeFileSync(page, 'Le chien court.');

    await ingestCommand(page, { source: 'Rémi, ch. 1', book: 'Rémi' });

    expect(ocr.extractFromText).toHaveBeenCalledWith('Le chien court.');
    expect(ocr.extract).not.toHaveBeenCalled();
    const batch = db.getDb().prepare('SELECT id, source FROM batches').get() as {
      id: string;
      source: string;
    };
    expect(batch.source).toBe(page);
    const pending = JSON.parse(readFileSync(join('data', 'pending', `${batch.id}.json`), 'utf8'));
    expect(pending).toMatchObject({ image: page, book: 'Rémi', source: 'Rémi, ch. 1' });

    await reviewCommand(batch.id, { acceptAll: true });
    expect(db.findCardByLemmaPos('chien', 'noun')).toMatchObject({
      status: 'reviewed',
      book: 'Rémi',
    });
  });

  it('sends any other file as an image', async () => {
    const { ingestCommand } = await import('./ingest.ts');
    await ingestCommand(join(tempDir, 'page-42.jpg'), { source: 'p.42' });
    expect(ocr.extract).toHaveBeenCalledWith(join(tempDir, 'page-42.jpg'), { source: 'p.42' });
  });
});
