import { uidFor } from '../lib/hash.js';
import type { Candidate, PartOfSpeech } from './schema.js';

export function buildUid(lemma: string, pos: PartOfSpeech): string {
  return uidFor(lemma, pos);
}

export function defaultLemmaDisplay(lemma: string, pos: PartOfSpeech, gender?: 'm' | 'f' | null) {
  if (pos !== 'noun') return lemma;
  if (gender === 'f') return `la ${lemma}`;
  if (gender === 'm') return `le ${lemma}`;
  return lemma;
}

export function normalizeCandidate(c: Candidate): Candidate {
  const lemma = c.lemma.trim().toLowerCase();
  const rawDisplay = c.lemma_display?.trim();
  const lemma_display = rawDisplay && rawDisplay.length > 0
    ? rawDisplay
    : defaultLemmaDisplay(lemma, c.pos, c.gender);
  return {
    ...c,
    lemma,
    lemma_display,
    sentence: c.sentence?.trim() || null,
    translation: c.translation?.trim() || null,
    notes: c.notes?.trim() || null,
    gender: c.gender ?? null,
  };
}
