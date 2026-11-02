import { cachePath, writeCache } from '../../lib/cache.ts';
import { config } from '../../lib/config.ts';
import { sha1 } from '../../lib/hash.ts';
import type {
  AudioResult,
  SentenceAudioProvider,
  VoiceRole,
  WordTtsProvider,
} from './types.ts';

const PROVIDER = 'elevenlabs';

function resolveVoiceId(role: VoiceRole): string {
  const fallback = config.elevenLabsVoiceId;
  switch (role) {
    case 'm':
      return config.elevenLabsVoiceIdM || fallback;
    case 'f':
      return config.elevenLabsVoiceIdF || fallback;
    case 'n':
      return config.elevenLabsVoiceIdN || fallback;
  }
}

async function synthesize(
  text: string,
  category: 'audio/words' | 'audio/sentences',
  role: VoiceRole,
): Promise<AudioResult> {
  if (!config.elevenLabsApiKey) {
    throw new Error('ELEVENLABS_API_KEY is not set');
  }
  const voiceId = resolveVoiceId(role);
  if (!voiceId) {
    throw new Error(
      `ElevenLabs voice id for role "${role}" is not set ` +
        '(set ELEVENLABS_VOICE_ID, or per-role ELEVENLABS_VOICE_ID_M/_F/_N)',
    );
  }
  const cacheKey = `${PROVIDER}:${config.elevenLabsModelId}:${voiceId}:${text}`;
  const cf = cachePath(category, cacheKey);
  if (cf.hit) return { path: cf.path, hash: cf.hash, provider: PROVIDER };

  const url =
    `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}` +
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
  async fetch(sentence: string, role: VoiceRole) {
    return synthesize(sentence, 'audio/sentences', role);
  },
};

export const elevenLabsWordTts: WordTtsProvider = {
  id: PROVIDER,
  async fetch(lemma: string, role: VoiceRole): Promise<AudioResult> {
    return synthesize(lemma, 'audio/words', role);
  },
};
