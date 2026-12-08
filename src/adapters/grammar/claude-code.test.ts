import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { config } from '../../lib/config.ts';
import { buildPrompt, claudeCodeGrammar } from './claude-code.ts';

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
  text: '[стр. 1]\nNous habitons ici.',
  catalog: [
    { id: 'present.base', title: 'Verbes réguliers et usuels', topic: 'Présent', level: 'A1' },
  ],
};

describe('claudeCodeGrammar', () => {
  it('parses a recorded response, ignoring the prose around the JSON', async () => {
    config.claudeBin = fakeClaude(`cat '${fixture}'`);
    const findings = await claudeCodeGrammar.extract(request);
    expect(findings).toHaveLength(6);
    expect(findings[0]).toEqual({
      aspect_id: 'negation.a1',
      phrase: null,
      quote: 'Je ne mange pas de viande.',
      page: 2,
    });
    expect(findings[4]).toMatchObject({ aspect_id: null, phrase: 'Nombres ordinaux' });
  });

  it('puts the catalog ids and the text into the prompt', () => {
    const prompt = buildPrompt(request);
    expect(prompt).toContain('present.base (A1): Présent — Verbes réguliers et usuels');
    expect(prompt).toContain('Nous habitons ici.');
  });

  // A textbook unit uses the present, articles and questions everywhere; only what it works on
  // belongs to the unit, or a welcome unit comes back with twenty findings.
  it('asks only for grammar the text teaches, not forms that merely occur', () => {
    const prompt = buildPrompt(request);
    expect(prompt).toContain('teaches or practises');
    expect(prompt).toContain('Forms that merely occur');
    expect(prompt).toContain('return []');
    expect(prompt).not.toContain('Report only grammar the text actually uses');
  });

  it('rejects a finding with neither an id nor a phrase', async () => {
    config.claudeBin = fakeClaude(`echo '[{"aspect_id":null,"quote":"x"}]'`);
    await expect(claudeCodeGrammar.extract(request)).rejects.toThrow();
  });
});
