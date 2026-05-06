import { cachePath, writeCache } from '../../lib/cache.js';
import { config } from '../../lib/config.js';
import { sha1 } from '../../lib/hash.js';
import type { AudioResult, SentenceAudioProvider } from './types.js';

const PROVIDER = 'elevenlabs';

async function synthesize(
  text: string,
  category: 'audio/words' | 'audio/sentences',
): Promise<AudioResult> {
  if (!config.elevenLabsApiKey) {
    throw new Error('ELEVENLABS_API_KEY is not set');
  }
  if (!config.elevenLabsVoiceId) {
    throw new Error('ELEVENLABS_VOICE_ID is not set');
  }
  const cacheKey = `${PROVIDER}:${config.elevenLabsModelId}:${config.elevenLabsVoiceId}:${text}`;
  const cf = cachePath(category, cacheKey);
  if (cf.hit) return { path: cf.path, hash: cf.hash, provider: PROVIDER };

  const url =
    `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(config.elevenLabsVoiceId)}` +
    '?output_format=mp3_44100_128';
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'xi-api-key': config.elevenLabsApiKey,
      'Content-Type': 'application/json',
      Accept: 'audio/mpeg',
    },
    body: JSON.stringify({
      text,
      model_id: config.elevenLabsModelId,
      // Default voice settings; tune per voice if needed.
      voice_settings: { stability: 0.5, similarity_boost: 0.75 },
    }),
  });
  if (!res.ok) {
    throw new Error(`ElevenLabs TTS failed: ${res.status} ${await res.text()}`);
  }
  writeCache(cf.path, Buffer.from(await res.arrayBuffer()));
  return { path: cf.path, hash: sha1(cacheKey), provider: PROVIDER };
}

export const elevenLabsSentenceTts: SentenceAudioProvider = {
  id: PROVIDER,
  async fetch(sentence: string) {
    return synthesize(sentence, 'audio/sentences');
  },
};

export const elevenLabsWordTts: { id: string; fetch: (l: string) => Promise<AudioResult> } = {
  id: PROVIDER,
  async fetch(lemma: string): Promise<AudioResult> {
    return synthesize(lemma, 'audio/words');
  },
};
