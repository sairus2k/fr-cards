import { config } from '../../lib/config.ts';
import { elevenLabsSentenceTts, elevenLabsWordTts } from './elevenlabs.ts';
import { forvoWordAudio } from './forvo.ts';
import { googleSentenceTts, googleWordTts } from './google-tts.ts';
import { shtookaWordAudio } from './shtooka.ts';
import type { SentenceAudioProvider, WordAudioProvider, WordTtsProvider } from './types.ts';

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

export function pickWordAudio(): WordAudioProvider | null {
  switch (config.wordAudioProvider) {
    case 'forvo':
      return forvoWordAudio;
    case 'shtooka':
      return shtookaWordAudio;
    case 'none':
      return null;
  }
}
