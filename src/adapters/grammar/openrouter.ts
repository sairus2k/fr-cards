import { z } from 'zod';
import { config } from '../../lib/config.ts';
import { createOpenRouterClient, type LlmClient } from '../llm/openrouter.ts';
import { buildPrompt } from './claude-code.ts';
import { type GrammarExtractor, GrammarFinding } from './types.ts';

export function openRouterGrammar(llm: LlmClient = createOpenRouterClient()): GrammarExtractor {
  return {
    id: 'openrouter',
    extract: (req) =>
      llm.json({
        model: config.llmModel,
        prompt: buildPrompt(req),
        schema: z.array(GrammarFinding),
        name: 'grammar_findings',
      }),
  };
}
