import { CandidateList, TocUnitList } from '../../core/schema.ts';
import { config } from '../../lib/config.ts';
import { createOpenRouterClient, type LlmClient } from '../llm/openrouter.ts';
import { PROMPT_ATTACHED, PROMPT_TEXT, READ_PROMPT_ATTACHED, TOC_PROMPT } from './prompts.ts';
import type { OcrProvider } from './types.ts';

export function openRouterOcr(llm: LlmClient = createOpenRouterClient()): OcrProvider {
  return {
    id: 'openrouter',
    extract: (imagePath) =>
      llm.json({
        model: config.llmVisionModel,
        prompt: PROMPT_ATTACHED,
        files: [imagePath],
        schema: CandidateList,
        name: 'candidates',
      }),
    async readText(filePath) {
      const text = (
        await llm.text({
          model: config.llmVisionModel,
          prompt: READ_PROMPT_ATTACHED,
          files: [filePath],
        })
      ).trim();
      if (!text) throw new Error('No text recognized');
      return text;
    },
    extractFromText: (text) =>
      llm.json({
        model: config.llmModel,
        prompt: `${PROMPT_TEXT}\n\nText:\n${text}\n`,
        schema: CandidateList,
        name: 'candidates',
      }),
    parseToc(text, catalog) {
      const lines = catalog.map((a) => `${a.id} (${a.level}): ${a.title}`).join('\n');
      return llm.json({
        model: config.llmModel,
        prompt: `${TOC_PROMPT}\n\nCatalog:\n${lines}\n\nTable of contents:\n${text}\n`,
        schema: TocUnitList,
        name: 'toc_units',
      });
    },
  };
}
