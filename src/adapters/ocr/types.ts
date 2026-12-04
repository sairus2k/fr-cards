import type { Candidate } from '../../core/schema.ts';

export interface OcrProvider {
  readonly id: string;
  /** Extracts vocabulary candidates from a single image. */
  extract(imagePath: string, opts?: { source?: string }): Promise<Candidate[]>;
  /** Transcribes the text of a photo or PDF page. */
  readText(filePath: string): Promise<string>;
  /** Extracts vocabulary candidates from French text. */
  extractFromText(text: string): Promise<Candidate[]>;
}
