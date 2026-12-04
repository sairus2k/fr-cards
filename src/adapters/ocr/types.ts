import type { Candidate, TocUnit } from '../../core/schema.ts';

export interface OcrProvider {
  readonly id: string;
  /** Extracts vocabulary candidates from a single image. */
  extract(imagePath: string, opts?: { source?: string }): Promise<Candidate[]>;
  /** Transcribes the text of a photo or PDF page. */
  readText(filePath: string): Promise<string>;
  /** Extracts vocabulary candidates from French text. */
  extractFromText(text: string): Promise<Candidate[]>;
  /**
   * Splits a table of contents into units and maps each unit's grammar to the given catalog;
   * grammar that fits no catalog aspect comes back as `unmatched`.
   */
  parseToc(
    text: string,
    catalog: readonly { id: string; title: string; level: string }[],
  ): Promise<TocUnit[]>;
}
