import { z } from 'zod';

/**
 * One grammar point the LLM found in a material. `aspect_id` is a catalog id, or null when
 * nothing in the catalog fits; `phrase` then names what was found.
 */
export const GrammarFinding = z
  .object({
    aspect_id: z.string().nullable(),
    phrase: z.string().nullable().optional(),
    quote: z.string().min(1),
    page: z.number().int().positive().nullable().optional(),
  })
  .refine((f) => f.aspect_id || f.phrase, 'a finding needs an aspect_id or a phrase');
export type GrammarFinding = z.infer<typeof GrammarFinding>;

export interface GrammarRequest {
  /** The material's text; photo pages are separated by "[стр. N]" markers. */
  text: string;
  catalog: { id: string; title: string; topic: string; level: string }[];
}

export interface GrammarExtractor {
  readonly id: string;
  extract(req: GrammarRequest): Promise<GrammarFinding[]>;
}
