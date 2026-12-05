import { resolve } from 'node:path';
import { execa } from 'execa';
import { type Candidate, CandidateList, type TocUnit, TocUnitList } from '../../core/schema.ts';
import { config } from '../../lib/config.ts';
import { PROMPT, PROMPT_TEXT, READ_PROMPT, TOC_PROMPT } from './prompts.ts';
import type { OcrProvider } from './types.ts';

export function extractJsonArray(stdout: string): string {
  const trimmed = stdout.trim();
  if (trimmed.startsWith('[')) return trimmed;
  // Try to find the first [...] block
  const start = trimmed.indexOf('[');
  const end = trimmed.lastIndexOf(']');
  if (start >= 0 && end > start) return trimmed.slice(start, end + 1);
  throw new Error('Could not locate JSON array in claude output');
}

export async function runClaude(prompt: string): Promise<string> {
  const result = await execa(
    config.claudeBin,
    ['-p', prompt, '--output-format', 'text', '--allowedTools', 'Read'],
    { reject: false, timeout: 5 * 60_000 },
  );
  if (result.failed) {
    // Not result.shortMessage: it echoes the whole prompt from the command line.
    const reason = result.timedOut
      ? 'timed out'
      : result.exitCode === undefined
        ? `could not be started (${config.claudeBin}: ${result.code}); check CLAUDE_BIN`
        : `exited with ${result.exitCode}`;
    throw new Error(`claude ${reason}: ${result.stderr}`);
  }
  return result.stdout;
}

export const claudeCodeOcr: OcrProvider = {
  id: 'claude_code',
  async extract(imagePath: string): Promise<Candidate[]> {
    const stdout = await runClaude(`${PROMPT}\n\nImage path: ${resolve(imagePath)}\n`);
    return CandidateList.parse(JSON.parse(extractJsonArray(stdout)));
  },
  async readText(filePath: string): Promise<string> {
    const text = (await runClaude(`${READ_PROMPT}\n\nFile path: ${resolve(filePath)}\n`)).trim();
    if (!text) throw new Error('No text recognized');
    return text;
  },
  async extractFromText(text: string): Promise<Candidate[]> {
    const stdout = await runClaude(`${PROMPT_TEXT}\n\nText:\n${text}\n`);
    return CandidateList.parse(JSON.parse(extractJsonArray(stdout)));
  },
  async parseToc(text, catalog): Promise<TocUnit[]> {
    const lines = catalog.map((a) => `${a.id} (${a.level}): ${a.title}`).join('\n');
    const stdout = await runClaude(
      `${TOC_PROMPT}\n\nCatalog:\n${lines}\n\nTable of contents:\n${text}\n`,
    );
    return TocUnitList.parse(JSON.parse(extractJsonArray(stdout)));
  },
};
