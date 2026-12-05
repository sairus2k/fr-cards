import { z } from 'zod';
import { config } from '../../lib/config.ts';
import { createOpenRouterClient, type LlmClient } from '../llm/openrouter.ts';
import { buildPrompt } from './claude-code.ts';
import { type ComprehensionGenerator, GeneratedQuestion } from './types.ts';

export function openRouterComprehension(
  llm: LlmClient = createOpenRouterClient(),
): ComprehensionGenerator {
  return {
    id: 'openrouter',
    generate: (req) =>
      llm.json({
        model: config.llmModel,
        prompt: buildPrompt(req),
        schema: z.array(GeneratedQuestion),
        name: 'comprehension_questions',
      }),
  };
}
