import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

// Loaded here rather than via `node --env-file` so the built CLI and the fr-cards bin
// get it too. Variables already set in the environment are not overridden.
const envPath = resolve(process.cwd(), '.env');
if (existsSync(envPath)) process.loadEnvFile(envPath);

export const config = {
  ankiConnectUrl: process.env.ANKI_CONNECT_URL ?? 'http://127.0.0.1:8765',
  ankiDeck: process.env.ANKI_DECK ?? 'Français::Vocabulaire',
  ankiVocabModel: process.env.ANKI_VOCAB_MODEL ?? 'FR-Vocab-v1',
  ankiClozeModel: process.env.ANKI_CLOZE_MODEL ?? 'FR-Cloze-v1',

  forvoApiKey: process.env.FORVO_API_KEY ?? '',

  wordAudioProvider: (process.env.WORD_AUDIO_PROVIDER ?? 'forvo') as 'forvo' | 'shtooka' | 'none',
  shtookaDataPath: process.env.SHTOOKA_DATA_PATH ?? resolve(process.cwd(), 'data/shtooka'),

  ttsProvider: (process.env.TTS_PROVIDER ?? 'google') as 'google' | 'elevenlabs',

  googleCredentials: process.env.GOOGLE_APPLICATION_CREDENTIALS ?? '',
  googleTtsVoice: process.env.GOOGLE_TTS_VOICE ?? 'fr-FR-Neural2-D',
  googleTtsVoiceM: process.env.GOOGLE_TTS_VOICE_M ?? '',
  googleTtsVoiceF: process.env.GOOGLE_TTS_VOICE_F ?? '',
  googleTtsVoiceN: process.env.GOOGLE_TTS_VOICE_N ?? '',
  googleTtsLang: process.env.GOOGLE_TTS_LANG ?? 'fr-FR',

  elevenLabsApiKey: process.env.ELEVENLABS_API_KEY ?? '',
  elevenLabsVoiceId: process.env.ELEVENLABS_VOICE_ID ?? '',
  elevenLabsVoiceIdM: process.env.ELEVENLABS_VOICE_ID_M ?? '',
  elevenLabsVoiceIdF: process.env.ELEVENLABS_VOICE_ID_F ?? '',
  elevenLabsVoiceIdN: process.env.ELEVENLABS_VOICE_ID_N ?? '',
  elevenLabsModelId: process.env.ELEVENLABS_MODEL_ID ?? 'eleven_multilingual_v2',

  imageProvider: (process.env.IMAGE_PROVIDER ?? 'flux') as 'flux' | 'openai' | 'none',
  replicateApiToken: process.env.REPLICATE_API_TOKEN ?? '',
  openaiApiKey: process.env.OPENAI_API_KEY ?? '',
  openaiImageModel: process.env.OPENAI_IMAGE_MODEL ?? 'dall-e-3',

  claudeBin: process.env.CLAUDE_BIN ?? 'claude',

  openrouterApiKey: process.env.OPENROUTER_API_KEY ?? '',
  openrouterBaseUrl: process.env.OPENROUTER_BASE_URL ?? 'https://openrouter.ai/api/v1',
  llmProvider: process.env.LLM_PROVIDER as 'openrouter' | 'claude_code' | undefined,
  llmModel: process.env.LLM_MODEL ?? 'anthropic/claude-sonnet-5.5',
  llmVisionModel: process.env.LLM_VISION_MODEL ?? 'anthropic/claude-sonnet-5.5',
  llmAudioModel: process.env.LLM_AUDIO_MODEL ?? 'google/gemini-3.1-flash-lite',

  port: Number(process.env.PORT ?? 3000),
  webRoot: resolve(process.cwd(), 'dist/web'),

  dataDir: resolve(process.cwd(), 'data'),
  mediaDir: resolve(process.cwd(), 'data/media'),
  pendingDir: resolve(process.cwd(), 'data/pending'),
  dbPath: resolve(process.cwd(), 'data/cards.db'),
  migrationsDir: resolve(process.cwd(), 'migrations'),
};
