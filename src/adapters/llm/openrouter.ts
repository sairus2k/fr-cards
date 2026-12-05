import { readFile } from 'node:fs/promises';
import { basename, extname } from 'node:path';
import { z } from 'zod';
import { config } from '../../lib/config.ts';

export interface LlmRequest {
  model: string;
  prompt: string;
  /** Files sent along with the prompt; the type is taken from the extension. */
  files?: string[];
}

export interface LlmJsonRequest<T> extends LlmRequest {
  schema: z.ZodType<T>;
  /** Names the schema for the provider. */
  name: string;
}

export interface LlmClient {
  /** Free-form text answer. */
  text(req: LlmRequest): Promise<string>;
  /** Answer constrained to `schema` and validated against it again on return. */
  json<T>(req: LlmJsonRequest<T>): Promise<T>;
}

type ContentPart = { type: string; [key: string]: unknown };

const IMAGE_TYPES: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
};

const AUDIO_FORMATS = new Set(['mp3', 'wav', 'm4a', 'aac', 'ogg', 'flac', 'aiff']);

/** One message part per input type: a new input type is another entry here, not another code path. */
async function filePart(path: string): Promise<ContentPart> {
  const ext = extname(path).toLowerCase();
  const data = (await readFile(path)).toString('base64');
  const image = IMAGE_TYPES[ext];
  if (image) return { type: 'image_url', image_url: { url: `data:${image};base64,${data}` } };
  if (ext === '.pdf') {
    return {
      type: 'file',
      file: { filename: basename(path), file_data: `data:application/pdf;base64,${data}` },
    };
  }
  const format = ext.slice(1);
  if (AUDIO_FORMATS.has(format)) return { type: 'input_audio', input_audio: { data, format } };
  throw new Error(`Unsupported file type for the LLM: ${ext || basename(path)}`);
}

// json_schema needs an object at the root, so arrays travel as {"items": [...]}.
function rootSchema(schema: z.ZodType): { json: object; wrapped: boolean } {
  const { $schema: _, ...json } = z.toJSONSchema(schema, { target: 'draft-7' });
  if (json.type !== 'array') return { json, wrapped: false };
  return {
    json: {
      type: 'object',
      properties: { items: json },
      required: ['items'],
      additionalProperties: false,
    },
    wrapped: true,
  };
}

export function createOpenRouterClient(
  opts: { apiKey?: string; baseUrl?: string; fetch?: typeof fetch } = {},
): LlmClient {
  const apiKey = opts.apiKey ?? config.openrouterApiKey;
  const baseUrl = opts.baseUrl ?? config.openrouterBaseUrl;
  const doFetch = opts.fetch ?? fetch;

  async function complete(
    req: LlmRequest,
    extra: Record<string, unknown> = {},
    suffix = '',
  ): Promise<string> {
    const content = [
      { type: 'text', text: req.prompt + suffix },
      ...(await Promise.all((req.files ?? []).map(filePart))),
    ];
    const res = await doFetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: req.model,
        messages: [{ role: 'user', content }],
        // Route only to upstream providers that honour response_format.
        provider: { require_parameters: true },
        ...extra,
      }),
    });
    const body = (await res.json().catch(() => null)) as {
      choices?: { message?: { content?: string | null } }[];
      error?: { message?: string };
    } | null;
    if (!res.ok || body?.error) {
      const reason = body?.error?.message ?? `HTTP ${res.status}`;
      throw new Error(`OpenRouter request failed (${req.model}): ${reason}`);
    }
    const answer = body?.choices?.[0]?.message?.content;
    if (!answer) throw new Error(`OpenRouter returned no content (${req.model})`);
    return answer;
  }

  return {
    text: (req) => complete(req),
    async json<T>(req: LlmJsonRequest<T>): Promise<T> {
      const { json, wrapped } = rootSchema(req.schema);
      const answer = await complete(
        req,
        {
          response_format: {
            type: 'json_schema',
            json_schema: { name: req.name, strict: true, schema: json },
          },
        },
        wrapped ? '\n\nReturn the array wrapped as a JSON object: {"items": [...]}.' : '',
      );
      const parsed: unknown = JSON.parse(answer);
      return req.schema.parse(wrapped ? (parsed as { items: unknown }).items : parsed);
    },
  };
}
