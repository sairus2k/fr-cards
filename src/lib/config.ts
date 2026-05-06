import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

function loadDotenv(): void {
  const envPath = resolve(process.cwd(), '.env');
  if (!existsSync(envPath)) return;
  const text = readFileSync(envPath, 'utf8');
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (!(key in process.env)) process.env[key] = value;
  }
}

loadDotenv();

export const config = {
  ankiConnectUrl: process.env.ANKI_CONNECT_URL ?? 'http://127.0.0.1:8765',
  ankiDeck: process.env.ANKI_DECK ?? 'Français::Vocabulaire',
  ankiVocabModel: process.env.ANKI_VOCAB_MODEL ?? 'FR-Vocab-v1',
  ankiClozeModel: process.env.ANKI_CLOZE_MODEL ?? 'FR-Cloze-v1',

  forvoApiKey: process.env.FORVO_API_KEY ?? '',

  ttsProvider: (process.env.TTS_PROVIDER ?? 'google') as 'google' | 'elevenlabs',

  googleCredentials: process.env.GOOGLE_APPLICATION_CREDENTIALS ?? '',
  googleTtsVoice: process.env.GOOGLE_TTS_VOICE ?? 'fr-FR-Neural2-D',
  googleTtsLang: process.env.GOOGLE_TTS_LANG ?? 'fr-FR',

  elevenLabsApiKey: process.env.ELEVENLABS_API_KEY ?? '',
  elevenLabsVoiceId: process.env.ELEVENLABS_VOICE_ID ?? '',
  elevenLabsModelId: process.env.ELEVENLABS_MODEL_ID ?? 'eleven_multilingual_v2',

  imageProvider: (process.env.IMAGE_PROVIDER ?? 'flux') as 'flux' | 'openai' | 'none',
  replicateApiToken: process.env.REPLICATE_API_TOKEN ?? '',
  openaiApiKey: process.env.OPENAI_API_KEY ?? '',
  openaiImageModel: process.env.OPENAI_IMAGE_MODEL ?? 'dall-e-3',

  claudeBin: process.env.CLAUDE_BIN ?? 'claude',

  dataDir: resolve(process.cwd(), 'data'),
  mediaDir: resolve(process.cwd(), 'data/media'),
  pendingDir: resolve(process.cwd(), 'data/pending'),
  dbPath: resolve(process.cwd(), 'data/cards.db'),
  migrationsDir: resolve(process.cwd(), 'migrations'),
};
