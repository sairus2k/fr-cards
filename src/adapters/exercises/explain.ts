import { z } from 'zod';
import { runClaude } from '../ocr/claude-code.ts';
import { ExplainedCause, type ExplainRequest, type MistakeExplainer } from './types.ts';

const PROMPT = `You are a French teacher for a Russian-speaking learner. The learner made mistakes in a
fill-in-the-gap exercise. Do not list the mistakes one by one: group them by the underlying cause,
the habit of Russian (or a gap in a rule) that produced them.
Return ONLY a JSON object:
{
  "causes": [
    {
      "title": string,        // short, in Russian, names the habit, e.g. «Avoir там, где по-русски „быть“»
      "explanation": string,  // 1-3 sentences in Russian, set against the Russian habit
      "examples": string[],   // 1-3 short French examples of the correct usage, with a Russian gloss
      "items": number[]       // the "n" of every mistake that belongs to this cause
    }
  ]
}

Rules:
- Every mistake belongs to exactly one cause: each "n" appears once in total, none is left out.
- Prefer fewer causes; one mistake alone may be its own cause.
- Return ONLY the JSON object. No prose, no fences.`;

export function buildPrompt(req: ExplainRequest): string {
  const mistakes = req.mistakes
    .map(
      (m) =>
        `n=${m.n}: ${m.sentence} (${m.translation}) | expected: ${m.expected} | learner wrote: ${m.given ?? '(did not know)'}`,
    )
    .join('\n');
  return `${PROMPT}

Aspect: ${req.aspect.title} (${req.aspect.topic}, ${req.aspect.level})

Mistakes:
${mistakes}
`;
}

export function parseCauses(stdout: string): ExplainedCause[] {
  const start = stdout.indexOf('{');
  const end = stdout.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('Could not locate JSON object in claude output');
  const parsed = z
    .object({ causes: z.array(ExplainedCause) })
    .parse(JSON.parse(stdout.slice(start, end + 1)));
  return parsed.causes;
}

export const claudeCodeExplainer: MistakeExplainer = {
  id: 'claude_code',
  async explain(req) {
    return parseCauses(await runClaude(buildPrompt(req)));
  },
};
