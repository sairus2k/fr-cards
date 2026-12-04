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
