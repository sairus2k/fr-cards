import { cpSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ComprehensionGenerator } from '../adapters/comprehension/types.ts';

let tempDir: string;
let prevCwd: string;

beforeAll(() => {
  prevCwd = process.cwd();
  tempDir = realpathSync(mkdtempSync(join(tmpdir(), 'fr-cards-comprehension-api-')));
  cpSync(join(prevCwd, 'migrations'), join(tempDir, 'migrations'), { recursive: true });
  process.chdir(tempDir);
});

afterAll(() => {
  process.chdir(prevCwd);
  rmSync(tempDir, { recursive: true, force: true });
});

describe('comprehension API', () => {
  it('builds a test, answers it and reports a generation failure as an error', async () => {
    const db = await import('../core/db.ts');
    db.migrate();
    db.getDb()
      .prepare(
        `INSERT INTO materials (id, kind, source, text, want_cards, want_test, want_grammar, status, created_at)
         VALUES ('m1', 'text', 'Édito A1', 'Marie habite à Lyon.', 0, 1, 0, 'processed', 1)`,
      )
      .run();

    let fail = true;
    const generator: ComprehensionGenerator = {
      id: 'fake',
      async generate() {
        if (fail) throw new Error('boom');
        return Array.from({ length: 6 }, (_, i) => ({
          question: `Où habite Marie (${i}) ?`,
          options: ['À Paris', 'À Lyon'],
          answer: 1,
          quote: 'Marie habite à Lyon.',
        }));
      },
    };
    const { createApp } = await import('./app.ts');
    const app = createApp({ comprehension: generator });
    const post = (path: string, body: unknown) =>
      app.request(path, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });

    const failed = await post('/api/comprehension/tests', { material_id: 'm1' });
    expect(failed.status).toBe(502);
    expect(((await failed.json()) as { error: string }).error).toContain('boom');
    expect((await post('/api/comprehension/tests', { material_id: 'nope' })).status).toBe(404);
    expect((await post('/api/comprehension/tests', {})).status).toBe(422);

    fail = false;
    const started = await post('/api/comprehension/tests', { material_id: 'm1' });
    expect(started.status).toBe(200);
    const test = (await started.json()) as { id: string };
    expect(JSON.stringify(test)).not.toContain('"answer":1');

    const wrong = await post(`/api/comprehension/tests/${test.id}/answer`, { choice: 0 });
    expect(await wrong.json()).toMatchObject({ correct: false });
    const right = await post(`/api/comprehension/tests/${test.id}/answer`, { choice: 1 });
    expect(await right.json()).toMatchObject({ correct: true });
    expect((await post(`/api/comprehension/tests/${test.id}/answer`, {})).status).toBe(422);
    expect((await post(`/api/comprehension/tests/${test.id}/answer`, { choice: 9 })).status).toBe(
      422,
    );
    expect((await app.request('/api/comprehension/tests/nope')).status).toBe(404);

    const material = (await (await app.request('/api/materials/m1')).json()) as {
      test: { id: string; status: string };
    };
    expect(material.test).toMatchObject({ id: test.id, status: 'active' });
  });
});
