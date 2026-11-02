export interface AudioResult {
  /** Absolute path to the produced .mp3 in media cache. */
  path: string;
  /** Provider id used (`forvo`, `google_tts`, ...). */
  provider: string;
  /** sha1 of the request input. */
  hash: string;
}

/** m = masculine voice, f = feminine voice, n = neutral (verbs, adv, phrases w/o gender). */
export type VoiceRole = 'm' | 'f' | 'n';

export interface WordAudioProvider {
  readonly id: string;
  /** Returns null if not available (e.g. lemma not on Forvo) so caller can fall back. */
  fetch(lemma: string, display?: string): Promise<AudioResult | null>;
}

export interface WordTtsProvider {
  readonly id: string;
  fetch(lemma: string, role: VoiceRole): Promise<AudioResult>;
}

export interface SentenceAudioProvider {
  readonly id: string;
  fetch(sentence: string, role: VoiceRole): Promise<AudioResult>;
}
