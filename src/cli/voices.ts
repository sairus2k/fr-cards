import { config } from '../lib/config.js';

interface VoiceItem {
  voice_id: string;
  name: string;
  category?: string;
  labels?: Record<string, string>;
}

interface VoicesResponse {
  voices: VoiceItem[];
  has_more?: boolean;
  next_page_token?: string | null;
}

export async function voicesCommand(): Promise<void> {
  if (!config.elevenLabsApiKey) {
    console.log('ELEVENLABS_API_KEY is not set in .env');
    process.exitCode = 1;
    return;
  }

  let pageToken: string | null | undefined;
  let total = 0;
  console.log('voice_id                          category       name');
  console.log('────────────────────────────────  ─────────────  ────────────────────────────');

  do {
    const url = new URL('https://api.elevenlabs.io/v2/voices');
    url.searchParams.set('page_size', '100');
    if (pageToken) url.searchParams.set('next_page_token', pageToken);
    const res = await fetch(url, { headers: { 'xi-api-key': config.elevenLabsApiKey } });
    if (!res.ok) {
      console.log(`ElevenLabs ${res.status}: ${await res.text()}`);
      process.exitCode = 1;
      return;
    }
    const body = (await res.json()) as VoicesResponse;
    for (const v of body.voices) {
      const category = (v.category ?? '').padEnd(13);
      console.log(`${v.voice_id.padEnd(32)}  ${category}  ${v.name}`);
      total++;
    }
    pageToken = body.has_more ? body.next_page_token : null;
  } while (pageToken);

  console.log(`\n${total} voices accessible. Pick one with category "premade" or "cloned" `);
  console.log('and put its voice_id into ELEVENLABS_VOICE_ID in .env.');
}
