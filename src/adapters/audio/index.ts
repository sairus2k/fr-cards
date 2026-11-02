import { config } from '../../lib/config.ts';
import { elevenLabsSentenceTts, elevenLabsWordTts } from './elevenlabs.ts';
import { googleSentenceTts, googleWordTts } from './google-tts.ts';
import type { SentenceAudioProvider, WordTtsProvider } from './types.ts';

export function pickSentenceTts(): SentenceAudioProvider {
  switch (config.ttsProvider) {
    case 'elevenlabs':
      return elevenLabsSentenceTts;
    case 'google':
      return googleSentenceTts;
  }
}

export function pickWordTtsFallback(): WordTtsProvider {
  switch (config.ttsProvider) {
    case 'elevenlabs':
      return elevenLabsWordTts;
    case 'google':
      return googleWordTts;
  }
}
