import { cpSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ExerciseGenerator } from '../adapters/exercises/types.ts';

let tempDir: string;
let prevCwd: string;

beforeAll(() => {
  prevCwd = process.cwd();
  tempDir = realpathSync(mkdtempSync(join(tmpdir(), 'fr-cards-exercises-api-')));
  cpSync(join(prevCwd, 'migrations'), join(tempDir, 'migrations'), { recursive: true });
  process.chdir(tempDir);
});

afterAll(() => {
  process.chdir(prevCwd);
  rmSync(tempDir, { recursive: true, force: true });
});

describe('exercises API', () => {
  it('runs a session, hides answers until given, and reports a generation failure as an error', async () => {
    const db = await import('../core/db.ts');
    db.migrate();
    const { seedGrammarCatalog } = await import('../core/grammar.ts');
    const { setGoal } = await import('../core/grammar-progress.ts');
    seedGrammarCatalog();
    setGoal({ level: 'A1', exam: 'DELF A1', targetDate: '2027-06-30' });
    db.getDb()
      .prepare(
        `INSERT INTO cards (uid, lemma, lemma_display, pos, status, created_at, updated_at)
         VALUES ('u1', 'enfant', 'enfant', 'noun', 'reviewed', 1, 1)`,
      )
      .run();

    let fail = true;
    const generator: ExerciseGenerator = {
      id: 'fake',
      async generate() {
        if (fail) throw new Error('boom');
        return Array.from({ length: 6 }, (_, i) => ({
          sentence: `Nous ___ ${i} enfants.`,
          translation: 'У нас дети.',
          answer: 'avons',
          words: ['enfant'],
        }));
      },
    };
    const { createApp } = await import('./app.ts');
    const app = createApp({ exercises: generator });
    const post = (path: string, body: unknown) =>
      app.request(path, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });

    const failed = await post('/api/exercises/sessions', { aspect_id: 'present.base' });
    expect(failed.status).toBe(502);
    expect(((await failed.json()) as { error: string }).error).toContain('boom');

    fail = false;
    const started = await post('/api/exercises/sessions', { aspect_id: 'present.base' });
    expect(started.status).toBe(201);
    const session = (await started.json()) as { id: string; current: object };
    expect(JSON.stringify(session)).not.toContain('avons');

    const skipped = await post(`/api/exercises/sessions/${session.id}/answer`, { answer: null });
    expect(await skipped.json()).toMatchObject({ correct: false, expected: 'avons' });
    const right = await post(`/api/exercises/sessions/${session.id}/answer`, { answer: ' AVONS' });
    expect(await right.json()).toMatchObject({ correct: true });
    expect((await post(`/api/exercises/sessions/${session.id}/answer`, {})).status).toBe(422);
    expect((await app.request('/api/exercises/sessions/nope')).status).toBe(404);
  });
});
