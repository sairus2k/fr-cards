import { config } from '../../lib/config.ts';
import { elevenLabsSentenceTts, elevenLabsWordTts } from './elevenlabs.ts';
import { googleSentenceTts, googleWordTts } from './google-tts.ts';
import type { AudioResult, SentenceAudioProvider } from './types.ts';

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
