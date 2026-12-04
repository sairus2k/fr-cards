import { z } from 'zod';
import { extractJsonArray, runClaude } from '../ocr/claude-code.ts';
import { type ExerciseGenerator, type ExerciseRequest, GeneratedItem } from './types.ts';

const PROMPT = `You write fill-in-the-gap French grammar exercises for a Russian-speaking learner.
Return ONLY a JSON array of items, each:
{
  "sentence": string,          // a French sentence with exactly one gap written as ___
  "translation": string,       // the full sentence in Russian
  "answer": string,            // what goes into the gap, in French
  "hint": string | null,       // short hint in Russian, or null
  "words": string[]            // the learner's words used in the sentence, copied exactly from the list
}

Rules:
- Practice the given grammar aspect; the gap is the form being practiced.
- Every sentence uses at least one of the learner's words, and the vocabulary stays at A1-A2.
- The sentence must have one correct answer; do not leave the gap where several forms fit.
- Level 1 is the easiest (the most regular, isolated case), level 3 mixes in the aspect's exceptions.
- Do not repeat any sentence from the "Already served" list.
- Return ONLY the JSON array. No prose, no fences.`;

export function buildPrompt(req: ExerciseRequest): string {
  const words = req.words
    .map((w) => (w.translation ? `${w.lemma_display} (${w.translation})` : w.lemma_display))
    .join('\n');
  const avoid = req.avoid.length ? req.avoid.join('\n') : '(none)';
  return `${PROMPT}

Aspect: ${req.aspect.title} (${req.aspect.topic}, ${req.aspect.level})
Level: ${req.level} of 3
Number of items: ${req.count}

The learner's words:
${words}

Already served:
${avoid}
`;
}

export function parseItems(stdout: string): GeneratedItem[] {
  return z.array(GeneratedItem).parse(JSON.parse(extractJsonArray(stdout)));
}

export const claudeCodeExercises: ExerciseGenerator = {
  id: 'claude_code',
  async generate(req) {
    return parseItems(await runClaude(buildPrompt(req)));
  },
};
