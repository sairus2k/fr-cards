import { config } from '../../lib/config.ts';
import { createOpenRouterClient, type LlmClient } from '../llm/openrouter.ts';
import type { Transcriber } from './types.ts';

const PROMPT =
  'Transcribe this French audio word for word. Reply with the transcript only: no timestamps, ' +
  'speaker labels, translation or commentary. If there is no speech, reply with nothing.';

export function openRouterTranscriber(llm: LlmClient = createOpenRouterClient()): Transcriber {
  return {
    async transcribe(filePath) {
      const text = (
        await llm.text({ model: config.llmAudioModel, prompt: PROMPT, files: [filePath] })
      ).trim();
      if (!text) throw new Error('No speech recognized');
      return text;
    },
  };
}

// The claude CLI cannot read audio, so without OpenRouter the upload is refused up front.
export const unavailableTranscriber: Transcriber = {
  async transcribe() {
    throw new Error(
      'Audio transcription needs OPENROUTER_API_KEY; the Claude Code CLI cannot read audio',
    );
  },
};
