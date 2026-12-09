import { z } from 'zod';

export const PartOfSpeech = z.enum(['noun', 'verb', 'adj', 'adv', 'phrase']);
export type PartOfSpeech = z.infer<typeof PartOfSpeech>;

export const Gender = z.enum(['m', 'f']).nullable();
export type Gender = z.infer<typeof Gender>;

export const CardStatus = z.enum(['pending', 'reviewed', 'enriched', 'pushed']);
export type CardStatus = z.infer<typeof CardStatus>;

/** Candidate as produced by the OCR + extraction step. */
export const Candidate = z.object({
  lemma: z.string().trim().min(1),
  lemma_display: z.string().trim().min(1),
  pos: PartOfSpeech,
  gender: Gender.optional().nullable(),
  sentence: z.string().nullable().optional(),
  translation: z.string().nullable().optional(),
  notes: z.string().nullable().optional(),
  source: z.string().nullable().optional(),
  confidence: z.number().min(0).max(1).optional(),
});
export type Candidate = z.infer<typeof Candidate>;

export const CandidateList = z.array(Candidate);

/** One unit read from a textbook's table of contents; `aspects` are catalog ids. */
export const TocUnit = z.object({
  label: z.string(),
  title: z.string().nullable(),
  aspects: z.array(z.string()),
  unmatched: z.array(z.string()),
});
export type TocUnit = z.infer<typeof TocUnit>;
export const TocUnitList = z.array(TocUnit);

/** Persisted card row. */
export interface CardRow {
  uid: string;
  lemma: string;
  lemma_display: string;
  pos: PartOfSpeech;
  gender: Gender;
  sentence: string | null;
  translation: string | null;
  notes: string | null;
  book: string | null;
  status: CardStatus;
  anki_note_id: number | null;
  created_at: number;
  updated_at: number;
}

export type MediaKind = 'word_audio' | 'sentence_audio' | 'image';

export interface MediaRow {
  card_uid: string;
  kind: MediaKind;
  hash: string;
  path: string;
  provider: string;
  created_at: number;
}
