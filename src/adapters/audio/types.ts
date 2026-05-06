export interface AudioResult {
  /** Absolute path to the produced .mp3 in media cache. */
  path: string;
  /** Provider id used (`forvo`, `google_tts`, ...). */
  provider: string;
  /** sha1 of the request input. */
  hash: string;
}

export interface WordAudioProvider {
  readonly id: string;
  /** Returns null if not available (e.g. lemma not on Forvo) so caller can fall back. */
  fetch(lemma: string): Promise<AudioResult | null>;
}

export interface SentenceAudioProvider {
  readonly id: string;
  fetch(sentence: string): Promise<AudioResult>;
}
