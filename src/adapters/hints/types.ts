export interface HintRequest {
  lemma_display: string;
  pos: string;
  translation: string | null;
  sentence: string | null;
}

export interface HintWriter {
  readonly id: string;
  /** A short Russian hint for a word the learner keeps failing. */
  write(req: HintRequest): Promise<string>;
}
