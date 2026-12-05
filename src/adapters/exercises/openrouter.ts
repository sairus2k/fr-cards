import { z } from 'zod';
import { config } from '../../lib/config.ts';
import { createOpenRouterClient, type LlmClient } from '../llm/openrouter.ts';
import { buildPrompt as buildExercisePrompt } from './claude-code.ts';
import { buildPrompt as buildExplainPrompt } from './explain.ts';
import {
  type ExerciseGenerator,
  ExplainedCause,
  GeneratedItem,
  type MistakeExplainer,
} from './types.ts';

export function openRouterExercises(llm: LlmClient = createOpenRouterClient()): ExerciseGenerator {
  return {
    id: 'openrouter',
    generate: (req) =>
      llm.json({
        model: config.llmModel,
        prompt: buildExercisePrompt(req),
        schema: z.array(GeneratedItem),
        name: 'exercise_items',
      }),
  };
}

export function openRouterExplainer(llm: LlmClient = createOpenRouterClient()): MistakeExplainer {
  return {
    id: 'openrouter',
    async explain(req) {
      const { causes } = await llm.json({
        model: config.llmModel,
        prompt: buildExplainPrompt(req),
        schema: z.object({ causes: z.array(ExplainedCause) }),
        name: 'mistake_causes',
      });
      return causes;
    },
  };
}
