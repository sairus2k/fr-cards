import { cpSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

let tempDir: string;
let prevCwd: string;

beforeAll(() => {
  prevCwd = process.cwd();
  tempDir = realpathSync(mkdtempSync(join(tmpdir(), 'fr-cards-words-api-')));
  cpSync(join(prevCwd, 'migrations'), join(tempDir, 'migrations'), { recursive: true });
  process.chdir(tempDir);
});

afterAll(() => {
  process.chdir(prevCwd);
  rmSync(tempDir, { recursive: true, force: true });
});

async function setup() {
  const db = await import('../core/db.ts');
  const { config } = await import('../lib/config.ts');
  db.migrate();
  db.getDb().exec('DELETE FROM cards;');
  db.upsertCard({
    uid: 'v',
    lemma: 'voiture',
    lemma_display: 'la voiture',
    pos: 'noun',
    gender: 'f',
    sentence: 'Son père gare la voiture.',
    translation: 'машина',
    status: 'pushed',
  });
  db.upsertCard({ uid: 'a', lemma: 'âge', lemma_display: "l'âge", pos: 'noun', status: 'pending' });
  const image = join(config.mediaDir, 'images', 'h.jpg');
  mkdirSync(join(config.mediaDir, 'images'), { recursive: true });
  writeFileSync(image, 'jpeg bytes');
  db.recordMedia({ card_uid: 'v', kind: 'image', hash: 'h', path: image, provider: 'fake' });
  db.recordMedia({
    card_uid: 'v',
    kind: 'sentence_audio',
    hash: 's',
    path: join(config.mediaDir, 'audio', 'sentences', 'gone.mp3'),
    provider: 'fake',
  });
  const { createApp } = await import('./app.ts');
  return createApp();
}

describe('/api/words', () => {
  it('lists every card in dictionary order', async () => {
    const app = await setup();
    const res = await app.request('/api/words');
    expect(res.status).toBe(200);
    const body = (await res.json()) as { uid: string; status: string }[];
    expect(body.map((w) => [w.uid, w.status])).toEqual([
      ['a', 'pending'],
      ['v', 'pushed'],
    ]);
  });

  it('returns one word with its media kinds, or 404', async () => {
    const app = await setup();
    const res = await app.request('/api/words/v');
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      lemma_display: 'la voiture',
      sentence: 'Son père gare la voiture.',
      sources: [],
      media: expect.arrayContaining(['image', 'sentence_audio']),
    });
    expect((await app.request('/api/words/nope')).status).toBe(404);
  });

  it('streams the card image', async () => {
    const app = await setup();
    const res = await app.request('/api/words/v/media/image');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/jpeg');
    expect(await res.text()).toBe('jpeg bytes');
  });

  it('answers 404 for missing media, a missing file or another kind', async () => {
    const app = await setup();
    for (const path of [
      '/api/words/a/media/image',
      '/api/words/v/media/sentence_audio',
      '/api/words/v/media/word_audio',
      '/api/words/v/media/whatever',
    ]) {
      expect((await app.request(path)).status, path).toBe(404);
    }
  });
});
