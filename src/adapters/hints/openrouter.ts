import { config } from '../../lib/config.ts';
import { createOpenRouterClient, type LlmClient } from '../llm/openrouter.ts';
import { buildPrompt } from './claude-code.ts';
import type { HintWriter } from './types.ts';

export function openRouterHints(llm: LlmClient = createOpenRouterClient()): HintWriter {
  return {
    id: 'openrouter',
    async write(req) {
      const hint = (await llm.text({ model: config.llmModel, prompt: buildPrompt(req) })).trim();
      if (!hint) throw new Error('OpenRouter returned an empty hint');
      return hint;
    },
  };
}
