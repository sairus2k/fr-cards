import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { config } from '../../lib/config.ts';
import { claudeCodeExercises } from './claude-code.ts';
import { claudeCodeExplainer } from './explain.ts';

const originalBin = config.claudeBin;
const fixture = join(import.meta.dirname, 'fixtures', 'response.txt');
let dir: string | undefined;

afterEach(() => {
  config.claudeBin = originalBin;
  if (dir) rmSync(dir, { recursive: true, force: true });
  dir = undefined;
});

// A stand-in `claude` that prints a recorded response, so the real adapter path runs offline.
function fakeClaude(body: string): string {
  dir = mkdtempSync(join(tmpdir(), 'fr-cards-fake-claude-'));
  const bin = join(dir, 'claude');
  writeFileSync(bin, `#!/bin/sh\n${body}\n`);
  chmodSync(bin, 0o755);
  return bin;
}

const request = {
  aspect: {
    id: 'present.base',
    title: 'Verbes réguliers et usuels',
    topic: 'Présent',
    level: 'A1',
  },
  level: 1,
  count: 6,
  words: [{ lemma_display: 'enfant', translation: 'ребёнок' }],
  avoid: [],
};

describe('claudeCodeExercises', () => {
  it('parses a recorded response, ignoring the prose around the JSON', async () => {
    config.claudeBin = fakeClaude(`cat '${fixture}'`);
    const items = await claudeCodeExercises.generate(request);
    expect(items).toHaveLength(6);
    expect(items[0]).toEqual({
      sentence: 'Nous ___ deux enfants et un chat.',
      translation: 'У нас двое детей и кот.',
      answer: 'avons',
      hint: 'Глагол выбираешь сам: être или avoir.',
      words: ['enfant', 'chat'],
    });
    expect(items[2]?.hint).toBeUndefined();
  });

  it('rejects an item without a gap', async () => {
    config.claudeBin = fakeClaude(
      `echo '[{"sentence":"Pas de trou","translation":"x","answer":"y","words":[]}]'`,
    );
    await expect(claudeCodeExercises.generate(request)).rejects.toThrow();
  });

  it('rejects output that is not JSON', async () => {
    config.claudeBin = fakeClaude('echo sorry');
    await expect(claudeCodeExercises.generate(request)).rejects.toThrow('Could not locate JSON');
  });
});

describe('claudeCodeExplainer', () => {
  it('parses a recorded response into causes', async () => {
    config.claudeBin = fakeClaude(
      `cat '${join(import.meta.dirname, 'fixtures', 'explanation.txt')}'`,
    );
    const causes = await claudeCodeExplainer.explain({
      aspect: request.aspect,
      mistakes: [],
    });
    expect(causes).toHaveLength(2);
    expect(causes[0]).toMatchObject({ title: expect.stringContaining('Avoir'), items: [1, 3] });
    expect(causes[1]?.examples).toHaveLength(1);
  });

  it('rejects a cause without items', async () => {
    config.claudeBin = fakeClaude(
      `echo '{"causes":[{"title":"t","explanation":"e","examples":[],"items":[]}]}'`,
    );
    await expect(
      claudeCodeExplainer.explain({ aspect: request.aspect, mistakes: [] }),
    ).rejects.toThrow();
  });
});
