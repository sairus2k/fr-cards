import type { Candidate } from '../../core/schema.ts';

export interface OcrProvider {
  readonly id: string;
  /** Extracts vocabulary candidates from a single image. */
  extract(imagePath: string, opts?: { source?: string }): Promise<Candidate[]>;
}
