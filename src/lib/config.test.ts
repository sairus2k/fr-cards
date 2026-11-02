import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

let tempDir: string;
let prevCwd: string;
const KEYS = ['ANKI_DECK', 'TTS_PROVIDER'] as const;
const saved: Record<string, string | undefined> = {};

beforeEach(() => {
  prevCwd = process.cwd();
  tempDir = mkdtempSync(join(tmpdir(), 'fr-cards-config-test-'));
  process.chdir(tempDir);
  for (const k of KEYS) {
    saved[k] = process.env[k];
    delete process.env[k];
  }
  vi.resetModules();
});

afterEach(() => {
  process.chdir(prevCwd);
  rmSync(tempDir, { recursive: true, force: true });
  for (const k of KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

describe('config', () => {
  it('reads values from .env in the current directory', async () => {
    writeFileSync('.env', 'ANKI_DECK="Test::Deck"\nTTS_PROVIDER=elevenlabs\n');
    const { config } = await import('./config.ts');
    expect(config.ankiDeck).toBe('Test::Deck');
    expect(config.ttsProvider).toBe('elevenlabs');
  });

  it('falls back to defaults when there is no .env', async () => {
    const { config } = await import('./config.ts');
    expect(config.ankiDeck).toBe('Français::Vocabulaire');
  });

  it('lets variables already in the environment win over .env', async () => {
    writeFileSync('.env', 'ANKI_DECK=FromFile\nTTS_PROVIDER=elevenlabs\n');
    process.env.ANKI_DECK = 'FromEnv';
    const { config } = await import('./config.ts');
    expect(config.ankiDeck).toBe('FromEnv');
    expect(config.ttsProvider).toBe('elevenlabs');
  });
});
