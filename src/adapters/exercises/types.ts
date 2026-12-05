import { z } from 'zod';

/** One fill-in-the-gap item as produced by the LLM; the gap in `sentence` is "___". */
export const GeneratedItem = z.object({
  sentence: z.string().refine((s) => s.split('___').length === 2, 'exactly one gap "___"'),
  translation: z.string().min(1),
  answer: z.string().min(1),
  hint: z.string().nullable().optional(),
  /** Deck words (as given in the request) that the sentence uses. */
  words: z.array(z.string()),
});
export type GeneratedItem = z.infer<typeof GeneratedItem>;

export interface ExerciseRequest {
  aspect: { id: string; title: string; topic: string; level: string };
  /** 1..3: how hard the items are within the aspect. */
  level: number;
  count: number;
  words: { lemma_display: string; translation: string | null }[];
  /** Sentences already served for this aspect; the model should not repeat them. */
  avoid: string[];
}

export interface ExerciseGenerator {
  readonly id: string;
  generate(req: ExerciseRequest): Promise<GeneratedItem[]>;
}

export interface MistakeToExplain {
  n: number;
  /** The sentence with its gap written as "___". */
  sentence: string;
  translation: string;
  expected: string;
  /** What the learner typed; null when they pressed «Не знаю». */
  given: string | null;
}

/** One cause as produced by the LLM; `items` are the numbers of the mistakes it explains. */
export const ExplainedCause = z.object({
  title: z.string().min(1),
  explanation: z.string().min(1),
  examples: z.array(z.string().min(1)),
  items: z.array(z.number().int()).min(1),
});
export type ExplainedCause = z.infer<typeof ExplainedCause>;

export interface ExplainRequest {
  aspect: { id: string; title: string; topic: string; level: string };
  mistakes: MistakeToExplain[];
}

export interface MistakeExplainer {
  readonly id: string;
  explain(req: ExplainRequest): Promise<ExplainedCause[]>;
}
