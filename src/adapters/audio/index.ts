import { config } from '../../lib/config.js';
import { elevenLabsSentenceTts, elevenLabsWordTts } from './elevenlabs.js';
import { googleSentenceTts, googleWordTts } from './google-tts.js';
import type { AudioResult, SentenceAudioProvider } from './types.js';

export function pickSentenceTts(): SentenceAudioProvider {
  switch (config.ttsProvider) {
    case 'elevenlabs':
      return elevenLabsSentenceTts;
    case 'google':
      return googleSentenceTts;
  }
}

export function pickWordTtsFallback(): { id: string; fetch: (l: string) => Promise<AudioResult> } {
  switch (config.ttsProvider) {
    case 'elevenlabs':
      return elevenLabsWordTts;
    case 'google':
      return googleWordTts;
  }
}
