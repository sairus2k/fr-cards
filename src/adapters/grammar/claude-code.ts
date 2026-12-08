import { z } from 'zod';
import { extractJsonArray, runClaude } from '../ocr/claude-code.ts';
import { type GrammarExtractor, GrammarFinding, type GrammarRequest } from './types.ts';

const PROMPT = `You will be given French text from a textbook or another source and a catalog of grammar aspects.
Find the grammar points the text teaches or practises and return ONLY a JSON array of items, each:
{
  "aspect_id": string | null,  // id of the catalog aspect it illustrates, or null if none fits
  "phrase": string | null,     // when aspect_id is null: the grammar point named in French, e.g. "Nombres ordinaux"
  "quote": string,             // one sentence or fragment copied exactly from the text that shows it
  "page": number | null        // the number N of the nearest preceding "[стр. N]" marker, or null if there are none
}

Rules:
- Use only ids from the catalog. Never invent an id; use null and a phrase instead.
- One item per grammar point; do not repeat an aspect.
- Report a grammar point only when the text works on it: explains it, sets it out in a rule box,
  a table or a conjugation, or builds an exercise around it.
- Forms that merely occur in dialogues, examples or exercise instructions do not count: a unit
  that says "Écoutez et répétez" does not teach the imperative, and "Je ne comprends pas" in a
  list of classroom phrases does not teach negation.
- If the text teaches no grammar, return [].
- Return ONLY the JSON array. No prose, no fences.`;

export function buildPrompt(req: GrammarRequest): string {
  const catalog = req.catalog
    .map((a) => `${a.id} (${a.level}): ${a.topic} — ${a.title}`)
    .join('\n');
  return `${PROMPT}\n\nCatalog:\n${catalog}\n\nText:\n${req.text}\n`;
}

export function parseFindings(stdout: string): GrammarFinding[] {
  return z.array(GrammarFinding).parse(JSON.parse(extractJsonArray(stdout)));
}

export const claudeCodeGrammar: GrammarExtractor = {
  id: 'claude_code',
  async extract(req) {
    return parseFindings(await runClaude(buildPrompt(req)));
  },
};
