import { existsSync, readFileSync } from 'node:fs';
import { cachePath, writeCache } from '../../lib/cache.ts';
import { config } from '../../lib/config.ts';
import { sha1 } from '../../lib/hash.ts';
import type {
  AudioResult,
  SentenceAudioProvider,
  VoiceRole,
  WordTtsProvider,
} from './types.ts';

function resolveVoice(role: VoiceRole): string {
  const fallback = config.googleTtsVoice;
  switch (role) {
    case 'm':
      return config.googleTtsVoiceM || fallback;
    case 'f':
      return config.googleTtsVoiceF || fallback;
    case 'n':
      return config.googleTtsVoiceN || fallback;
  }
}

interface ServiceAccount {
  client_email: string;
  private_key: string;
}

let _accessToken: { value: string; exp: number } | null = null;

function readServiceAccount(): ServiceAccount {
  if (!config.googleCredentials || !existsSync(config.googleCredentials)) {
    throw new Error(
      'GOOGLE_APPLICATION_CREDENTIALS is not set or the file does not exist. ' +
        'Set it to a service-account JSON path with TTS access.',
    );
  }
  return JSON.parse(readFileSync(config.googleCredentials, 'utf8')) as ServiceAccount;
}

async function getAccessToken(): Promise<string> {
  if (_accessToken && _accessToken.exp - 60_000 > Date.now()) return _accessToken.value;
  const sa = readServiceAccount();
  const { createSign } = await import('node:crypto');

  const now = Math.floor(Date.now() / 1000);
  const claim = {
    iss: sa.client_email,
    scope: 'https://www.googleapis.com/auth/cloud-platform',
    aud: 'https://oauth2.googleapis.com/token',
    exp: now + 3600,
    iat: now,
  };
  const header = { alg: 'RS256', typ: 'JWT' };
  const b64 = (obj: unknown) =>
    Buffer.from(JSON.stringify(obj)).toString('base64url');
  const unsigned = `${b64(header)}.${b64(claim)}`;
  const signer = createSign('RSA-SHA256');
  signer.update(unsigned);
  const signature = signer.sign(sa.private_key).toString('base64url');
  const jwt = `${unsigned}.${signature}`;

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: jwt,
    }),
  });
  if (!res.ok) {
    throw new Error(`Google token exchange failed: ${res.status} ${await res.text()}`);
  }
  const body = (await res.json()) as { access_token: string; expires_in: number };
  _accessToken = {
    value: body.access_token,
    exp: Date.now() + body.expires_in * 1000,
  };
  return body.access_token;
}

async function synthesize(
  text: string,
  category: 'audio/words' | 'audio/sentences',
  role: VoiceRole,
): Promise<AudioResult> {
  const voice = resolveVoice(role);
  const cacheKey = `google_tts:${config.googleTtsLang}:${voice}:${text}`;
  const cf = cachePath(category, cacheKey);
  if (cf.hit) return { path: cf.path, hash: cf.hash, provider: 'google_tts' };

  const token = await getAccessToken();
  const res = await fetch('https://texttospeech.googleapis.com/v1/text:synthesize', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      input: { text },
      voice: { languageCode: config.googleTtsLang, name: voice },
      audioConfig: { audioEncoding: 'MP3' },
    }),
  });
  if (!res.ok) {
    throw new Error(`Google TTS failed: ${res.status} ${await res.text()}`);
  }
  const body = (await res.json()) as { audioContent: string };
  writeCache(cf.path, Buffer.from(body.audioContent, 'base64'));
  return { path: cf.path, hash: sha1(cacheKey), provider: 'google_tts' };
}

export const googleSentenceTts: SentenceAudioProvider = {
  id: 'google_tts',
  async fetch(sentence: string, role: VoiceRole) {
    return synthesize(sentence, 'audio/sentences', role);
  },
};

/** Fallback word TTS — never returns null (synthesizer always succeeds or throws). */
export const googleWordTts: WordTtsProvider = {
  id: 'google_tts',
  async fetch(lemma: string, role: VoiceRole): Promise<AudioResult> {
    return synthesize(lemma, 'audio/words', role);
  },
};
