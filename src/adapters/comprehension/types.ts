import { z } from 'zod';

/** One multiple-choice question as produced by the LLM; `answer` indexes `options`. */
export const GeneratedQuestion = z
  .object({
    question: z.string().min(1),
    options: z.array(z.string().min(1)).min(2).max(5),
    answer: z.number().int().min(0),
    /** A passage copied from the text that the question is about. */
    quote: z.string().min(1),
  })
  .refine((q) => q.answer < q.options.length, 'answer must index options');
export type GeneratedQuestion = z.infer<typeof GeneratedQuestion>;

export interface ComprehensionRequest {
  text: string;
  count: number;
}

export interface ComprehensionGenerator {
  readonly id: string;
  generate(req: ComprehensionRequest): Promise<GeneratedQuestion[]>;
}
