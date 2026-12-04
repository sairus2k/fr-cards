import { resolve } from 'node:path';
import { execa } from 'execa';
import { type Candidate, CandidateList, type TocUnit, TocUnitList } from '../../core/schema.ts';
import { config } from '../../lib/config.ts';
import type { OcrProvider } from './types.ts';

const PROMPT = `You will be given a path to an image of a French textbook page.
Read the image, identify French vocabulary worth teaching at A1–A2 level, and return ONLY a JSON array.

Each item must conform to this TypeScript type:
{
  "lemma": string,            // canonical form: infinitive for verbs, masc. singular for nouns/adjectives, lower case
  "lemma_display": string,    // form to show on the card (e.g. "le chat", "manger")
  "pos": "noun" | "verb" | "adj" | "adv" | "phrase",
  "gender": "m" | "f" | null, // only for nouns
  "sentence": string | null,  // example from the page if useful, otherwise an A1 example
  "translation": string | null, // Russian translation, short
  "notes": string | null,      // exception, idiom, or null
  "confidence": number          // 0..1
}

Rules:
- Skip proper nouns, numbers, very rare words.
- Skip function words unless they are explicitly the subject of the page.
- Deduplicate within the page; output each lemma at most once.
- Return ONLY the JSON array. No prose, no fences.`;

// Same item schema and rules as PROMPT, applied to text instead of an image.
const PROMPT_TEXT = PROMPT.replace(
  'You will be given a path to an image of a French textbook page.\nRead the image,',
  'You will be given French text from a textbook or another source.\nRead the text,',
);

const READ_PROMPT = `You will be given a path to a photo or PDF of a French textbook page.
Transcribe all the French text on it, in reading order. Return ONLY the transcribed text. No prose, no fences.`;

const TOC_PROMPT = `You will be given the table of contents of a French textbook and a catalog of grammar aspects.
Split it into units, in book order, and return ONLY a JSON array of:
{
  "label": string,            // as printed, e.g. "Unité 4"
  "title": string | null,     // the unit title, e.g. "Ma ville"
  "aspects": string[],        // ids of catalog aspects that the unit's grammar covers
  "unmatched": string[]       // grammar items of the unit that fit no catalog aspect, as printed
}

Use only ids from the catalog. Never invent an id; put such grammar into "unmatched".
Return ONLY the JSON array. No prose, no fences.`;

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
