import { config } from '../../lib/config.ts';
import { claudeCodeComprehension } from '../comprehension/claude-code.ts';
import { openRouterComprehension } from '../comprehension/openrouter.ts';
import type { ComprehensionGenerator } from '../comprehension/types.ts';
import { claudeCodeExercises } from '../exercises/claude-code.ts';
import { claudeCodeExplainer } from '../exercises/explain.ts';
import { openRouterExercises, openRouterExplainer } from '../exercises/openrouter.ts';
import type { ExerciseGenerator, MistakeExplainer } from '../exercises/types.ts';
import { claudeCodeGrammar } from '../grammar/claude-code.ts';
import { openRouterGrammar } from '../grammar/openrouter.ts';
import type { GrammarExtractor } from '../grammar/types.ts';
import { claudeCodeHints } from '../hints/claude-code.ts';
import { openRouterHints } from '../hints/openrouter.ts';
import type { HintWriter } from '../hints/types.ts';
import { claudeCodeOcr } from '../ocr/claude-code.ts';
import { openRouterOcr } from '../ocr/openrouter.ts';
import type { OcrProvider } from '../ocr/types.ts';
import { openRouterTranscriber, unavailableTranscriber } from '../transcribe/openrouter.ts';
import type { Transcriber } from '../transcribe/types.ts';

export interface LlmProviders {
  ocr: OcrProvider;
  exercises: ExerciseGenerator;
  explainer: MistakeExplainer;
  comprehension: ComprehensionGenerator;
  grammar: GrammarExtractor;
  hints: HintWriter;
  transcriber: Transcriber;
}

/**
 * OpenRouter when OPENROUTER_API_KEY is set (the NAS image has no `claude` binary);
 * LLM_PROVIDER=claude_code keeps the local Claude Code CLI even when a key is present.
 */
export function llmProviders(): LlmProviders {
  const provider = config.llmProvider ?? (config.openrouterApiKey ? 'openrouter' : 'claude_code');
  if (provider === 'claude_code') {
    return {
      ocr: claudeCodeOcr,
      exercises: claudeCodeExercises,
      explainer: claudeCodeExplainer,
      comprehension: claudeCodeComprehension,
      grammar: claudeCodeGrammar,
      hints: claudeCodeHints,
      transcriber: unavailableTranscriber,
    };
  }
  if (!config.openrouterApiKey) throw new Error('LLM_PROVIDER=openrouter needs OPENROUTER_API_KEY');
  return {
    ocr: openRouterOcr(),
    exercises: openRouterExercises(),
    explainer: openRouterExplainer(),
    comprehension: openRouterComprehension(),
    grammar: openRouterGrammar(),
    hints: openRouterHints(),
    transcriber: openRouterTranscriber(),
  };
}
