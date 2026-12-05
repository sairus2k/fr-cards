import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { config } from '../../lib/config.ts';
import { claudeCodeComprehension } from './claude-code.ts';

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

describe('claudeCodeComprehension', () => {
  it('parses a recorded response, ignoring the prose around the JSON', async () => {
    config.claudeBin = fakeClaude(`cat '${fixture}'`);
    const questions = await claudeCodeComprehension.generate({ text: 'x', count: 6 });
    expect(questions).toHaveLength(6);
    expect(questions[0]).toEqual({
      question: 'Où habite Marie ?',
      options: ['À Paris', 'À Lyon', 'À Nice'],
      answer: 1,
      quote: 'Marie habite à Lyon avec son frère.',
    });
  });

  it('rejects an answer that points outside the options', async () => {
    config.claudeBin = fakeClaude(
      `echo '[{"question":"q","options":["a","b"],"answer":2,"quote":"x"}]'`,
    );
    await expect(claudeCodeComprehension.generate({ text: 'x', count: 1 })).rejects.toThrow();
  });
});
