import { runClaude } from '../ocr/claude-code.ts';
import type { HintRequest, HintWriter } from './types.ts';

const PROMPT = `You help a Russian-speaking A1-A2 learner of French remember a word they keep failing in Anki.
Write a short hint in Russian, one to three sentences, plain text without markdown:
- the etymology or a memory aid for the word;
- if the word is easily confused with another French word (a false friend, a look-alike), add "Не путать с <word> — <meaning>".
Do not repeat the translation and do not invent facts you are not sure about.
Return ONLY the hint.`;

export function buildPrompt(req: HintRequest): string {
  return `${PROMPT}

Word: ${req.lemma_display} (${req.pos})
Translation: ${req.translation ?? 'unknown'}
Example: ${req.sentence ?? 'none'}
`;
}

export const claudeCodeHints: HintWriter = {
  id: 'claude_code',
  async write(req) {
    const hint = (await runClaude(buildPrompt(req))).trim();
    if (!hint) throw new Error('claude returned an empty hint');
    return hint;
  },
};
