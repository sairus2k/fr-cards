import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { config } from '../../lib/config.ts';
import { claudeCodeHints } from './claude-code.ts';

const originalBin = config.claudeBin;
let dir: string | undefined;

afterEach(() => {
  config.claudeBin = originalBin;
  if (dir) rmSync(dir, { recursive: true, force: true });
  dir = undefined;
});

function fakeClaude(body: string): string {
  dir = mkdtempSync(join(tmpdir(), 'fr-cards-fake-claude-'));
  const bin = join(dir, 'claude');
  writeFileSync(bin, `#!/bin/sh\n${body}\n`);
  chmodSync(bin, 0o755);
  return bin;
}

const req = { lemma_display: 'la bibliothèque', pos: 'noun', translation: null, sentence: null };

describe('claudeCodeHints', () => {
  it('returns the trimmed answer', async () => {
    config.claudeBin = fakeClaude(`echo '  От греч. biblion. Не путать с la librairie.  '`);
    expect(await claudeCodeHints.write(req)).toBe('От греч. biblion. Не путать с la librairie.');
  });

  it('rejects an empty answer', async () => {
    config.claudeBin = fakeClaude('true');
    await expect(claudeCodeHints.write(req)).rejects.toThrow();
  });
});
