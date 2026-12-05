import { z } from 'zod';
import { extractJsonArray, runClaude } from '../ocr/claude-code.ts';
import {
  type ComprehensionGenerator,
  type ComprehensionRequest,
  GeneratedQuestion,
} from './types.ts';

const PROMPT = `You write reading-comprehension questions about a French text for a Russian-speaking A1-A2 learner.
Return ONLY a JSON array of questions, each:
{
  "question": string,     // the question, in simple French
  "options": string[],    // 3 short answer options in French, exactly one of them correct
  "answer": number,       // index in "options" of the correct option, starting at 0
  "quote": string         // the passage of the text the question is about, copied exactly, one or two sentences
}

Rules:
- Ask about what the text says, not about grammar or vocabulary.
- Questions follow the order of the text and each is about a different passage.
- Put the correct option at different positions across the questions.
- "quote" must be a verbatim substring of the text: do not translate, shorten with "..." or fix it.
- Return ONLY the JSON array. No prose, no fences.`;

export function buildPrompt(req: ComprehensionRequest): string {
  return `${PROMPT}

Number of questions: ${req.count}

Text:
${req.text}
`;
}

export function parseQuestions(stdout: string): GeneratedQuestion[] {
  return z.array(GeneratedQuestion).parse(JSON.parse(extractJsonArray(stdout)));
}

export const claudeCodeComprehension: ComprehensionGenerator = {
  id: 'claude_code',
  async generate(req) {
    return parseQuestions(await runClaude(buildPrompt(req)));
  },
};
