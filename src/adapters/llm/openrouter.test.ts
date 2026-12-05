import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { config } from '../../lib/config.ts';
import { openRouterComprehension } from '../comprehension/openrouter.ts';
import { openRouterExercises, openRouterExplainer } from '../exercises/openrouter.ts';
import { openRouterGrammar } from '../grammar/openrouter.ts';
import { openRouterHints } from '../hints/openrouter.ts';
import { openRouterOcr } from '../ocr/openrouter.ts';
import { openRouterTranscriber, unavailableTranscriber } from '../transcribe/openrouter.ts';
import { llmProviders } from './index.ts';
import { createOpenRouterClient } from './openrouter.ts';

interface Sent {
  url: string;
  auth: string | null;
  body: {
    model: string;
    provider: { require_parameters: boolean };
    response_format?: {
      json_schema: {
        name: string;
        strict: boolean;
        schema: { required: string[]; properties: { items: { type: string } } };
      };
    };
    messages: { content: { type: string; text?: string; [k: string]: unknown }[] }[];
  };
}

// Stands in for OpenRouter: answers with a hand-written chat completion and records the request.
function fakeFetch(...answers: (string | Response)[]) {
  const sent: Sent[] = [];
  const impl = (async (url: string, init: RequestInit) => {
    sent.push({
      url,
      auth: new Headers(init.headers).get('authorization'),
      body: JSON.parse(String(init.body)),
    });
    const next = answers.shift();
    if (next instanceof Response) return next;
    return Response.json({ choices: [{ message: { role: 'assistant', content: next } }] });
  }) as unknown as typeof fetch;
  return {
    sent,
    client: createOpenRouterClient({ apiKey: 'k', baseUrl: 'http://or.test', fetch: impl }),
  };
}

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'fr-cards-llm-'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function file(name: string): string {
  const path = join(dir, name);
  writeFileSync(path, 'bytes');
  return path;
}

const CANDIDATES = JSON.stringify({
  items: [
    {
      lemma: 'chat',
      lemma_display: 'le chat',
      pos: 'noun',
      gender: 'm',
      sentence: 'Le chat dort.',
      translation: 'кот',
      notes: null,
      confidence: 0.9,
    },
  ],
});

describe('OpenRouter client', () => {
  it('sends an authorized request with the schema and require_parameters', async () => {
    const { sent, client } = fakeFetch('{"n": 3}');
    const out = await client.json({
      model: 'm/x',
      prompt: 'hi',
      schema: z.object({ n: z.number() }),
      name: 'num',
    });
    expect(out).toEqual({ n: 3 });
    expect(sent[0]?.url).toBe('http://or.test/chat/completions');
    expect(sent[0]?.auth).toBe('Bearer k');
    expect(sent[0]?.body.model).toBe('m/x');
    expect(sent[0]?.body.provider).toEqual({ require_parameters: true });
    expect(sent[0]?.body.response_format?.json_schema).toMatchObject({
      name: 'num',
      strict: true,
      schema: { type: 'object', properties: { n: { type: 'number' } } },
    });
  });

  it('wraps an array schema in an object and unwraps the answer', async () => {
    const { sent, client } = fakeFetch('{"items": ["a", "b"]}');
    const out = await client.json({
      model: 'm',
      prompt: 'p',
      schema: z.array(z.string()),
      name: 'strings',
    });
    expect(out).toEqual(['a', 'b']);
    const schema = sent[0]?.body.response_format?.json_schema.schema;
    expect(schema?.required).toEqual(['items']);
    expect(schema?.properties.items.type).toBe('array');
    expect(sent[0]?.body.messages[0]?.content[0]?.text).toContain('{"items": [...]}');
  });

  it('rejects an answer that does not match the schema', async () => {
    const { client } = fakeFetch('{"n": "three"}');
    await expect(
      client.json({ model: 'm', prompt: 'p', schema: z.object({ n: z.number() }), name: 'num' }),
    ).rejects.toThrow();
  });

  it('attaches images as data URLs and PDFs as files', async () => {
    const { sent, client } = fakeFetch('one', 'two');
    await client.text({ model: 'm', prompt: 'p', files: [file('a.PNG')] });
    await client.text({ model: 'm', prompt: 'p', files: [file('b.pdf')] });
    const png = sent[0]?.body.messages[0]?.content[1];
    expect(png).toEqual({
      type: 'image_url',
      image_url: { url: `data:image/png;base64,${Buffer.from('bytes').toString('base64')}` },
    });
    expect(sent[1]?.body.messages[0]?.content[1]).toMatchObject({
      type: 'file',
      file: { filename: 'b.pdf' },
    });
  });

  it('refuses a file type it cannot send, before calling the API', async () => {
    const { sent, client } = fakeFetch('x');
    await expect(client.text({ model: 'm', prompt: 'p', files: [file('a.txt')] })).rejects.toThrow(
      'Unsupported file type',
    );
    expect(sent).toHaveLength(0);
  });

  it('reports the API error message and the model', async () => {
    const { client } = fakeFetch(
      Response.json(
        { error: { message: 'No endpoints found that support structured outputs' } },
        { status: 404 },
      ),
    );
    await expect(client.text({ model: 'm/x', prompt: 'p' })).rejects.toThrow(
      'OpenRouter request failed (m/x): No endpoints found that support structured outputs',
    );
  });

  it('reports an HTTP failure without a JSON body, and an empty answer', async () => {
    const { client } = fakeFetch(new Response('bad gateway', { status: 502 }), '');
    await expect(client.text({ model: 'm', prompt: 'p' })).rejects.toThrow('HTTP 502');
    await expect(client.text({ model: 'm', prompt: 'p' })).rejects.toThrow('no content');
  });
});

describe('OpenRouter providers', () => {
  it('OCR extracts candidates from a photo with the vision model', async () => {
    const { sent, client } = fakeFetch(CANDIDATES);
    const out = await openRouterOcr(client).extract(file('page.jpg'));
    expect(out[0]).toMatchObject({ lemma: 'chat', pos: 'noun' });
    expect(sent[0]?.body.model).toBe(config.llmVisionModel);
    expect(sent[0]?.body.messages[0]?.content[0]?.text).toContain('You will be given an image');
    expect(sent[0]?.body.messages[0]?.content[1]?.type).toBe('image_url');
  });

  it('OCR reads text from a photo and refuses an empty transcription', async () => {
    const { sent, client } = fakeFetch('  Bonjour.\n', '  ');
    const ocr = openRouterOcr(client);
    expect(await ocr.readText(file('p.pdf'))).toBe('Bonjour.');
    expect(sent[0]?.body.model).toBe(config.llmVisionModel);
    expect(sent[0]?.body.response_format).toBeUndefined();
    await expect(ocr.readText(file('q.png'))).rejects.toThrow('No text recognized');
  });

  it('OCR extracts candidates from text with the text model', async () => {
    const { sent, client } = fakeFetch(CANDIDATES);
    const out = await openRouterOcr(client).extractFromText('Le chat dort.');
    expect(out).toHaveLength(1);
    expect(sent[0]?.body.model).toBe(config.llmModel);
    expect(sent[0]?.body.messages[0]?.content[0]?.text).toContain('Le chat dort.');
  });

  it('OCR parses a table of contents against the catalog', async () => {
    const { sent, client } = fakeFetch(
      JSON.stringify({
        items: [{ label: 'Unité 1', title: 'Ma ville', aspects: ['present.base'], unmatched: [] }],
      }),
    );
    const units = await openRouterOcr(client).parseToc('Unité 1 Ma ville', [
      { id: 'present.base', title: 'Présent', level: 'A1' },
    ]);
    expect(units).toEqual([
      { label: 'Unité 1', title: 'Ma ville', aspects: ['present.base'], unmatched: [] },
    ]);
    expect(sent[0]?.body.messages[0]?.content[0]?.text).toContain('present.base (A1): Présent');
  });

  it('grammar extraction returns validated findings', async () => {
    const { client } = fakeFetch(
      JSON.stringify({
        items: [{ aspect_id: 'present.base', phrase: null, quote: 'Nous habitons ici.', page: 1 }],
      }),
      JSON.stringify({ items: [{ aspect_id: null, quote: 'x' }] }),
    );
    const grammar = openRouterGrammar(client);
    const req = { text: 'Nous habitons ici.', catalog: [] };
    expect(await grammar.extract(req)).toHaveLength(1);
    await expect(grammar.extract(req)).rejects.toThrow();
  });

  it('comprehension generation returns validated questions and rejects a bad answer index', async () => {
    const question = {
      question: 'Où ?',
      options: ['À Lyon', 'À Nice'],
      quote: 'Elle habite à Lyon.',
    };
    const { client } = fakeFetch(
      JSON.stringify({ items: [{ ...question, answer: 0 }] }),
      JSON.stringify({ items: [{ ...question, answer: 2 }] }),
    );
    const gen = openRouterComprehension(client);
    expect(await gen.generate({ text: 'Elle habite à Lyon.', count: 1 })).toHaveLength(1);
    await expect(gen.generate({ text: 'x', count: 1 })).rejects.toThrow();
  });

  it('exercise generation returns validated items and rejects a missing gap', async () => {
    const item = {
      translation: 'Мы живём здесь.',
      answer: 'habitons',
      hint: null,
      words: ['habiter'],
    };
    const { client } = fakeFetch(
      JSON.stringify({ items: [{ ...item, sentence: 'Nous ___ ici.' }] }),
      JSON.stringify({ items: [{ ...item, sentence: 'Nous habitons ici.' }] }),
    );
    const gen = openRouterExercises(client);
    const req = {
      aspect: { id: 'present.base', title: 'Présent', topic: 'Présent', level: 'A1' },
      level: 1,
      count: 1,
      words: [{ lemma_display: 'habiter', translation: 'жить' }],
      avoid: [],
    };
    expect(await gen.generate(req)).toHaveLength(1);
    await expect(gen.generate(req)).rejects.toThrow();
  });

  it('mistake explanation returns the causes', async () => {
    const { sent, client } = fakeFetch(
      JSON.stringify({
        causes: [
          {
            title: 'Avoir',
            explanation: 'Объяснение.',
            examples: ['J’ai faim — я голоден'],
            items: [1],
          },
        ],
      }),
    );
    const causes = await openRouterExplainer(client).explain({
      aspect: { id: 'avoir', title: 'Avoir', topic: 'Verbes', level: 'A1' },
      mistakes: [
        { n: 1, sentence: 'Il ___ faim.', translation: 'Он голоден.', expected: 'a', given: null },
      ],
    });
    expect(causes).toHaveLength(1);
    expect(sent[0]?.body.response_format?.json_schema.schema.required).toEqual(['causes']);
  });
});

describe('hint writing', () => {
  it('returns the trimmed text and rejects an empty answer', async () => {
    const { client } = fakeFetch('  От греч. biblion.  ', '   ');
    const hints = openRouterHints(client);
    const req = {
      lemma_display: 'la bibliothèque',
      pos: 'noun',
      translation: null,
      sentence: null,
    };
    expect(await hints.write(req)).toBe('От греч. biblion.');
    await expect(hints.write(req)).rejects.toThrow();
  });
});

describe('llmProviders', () => {
  const saved = { ...config };
  afterEach(() => Object.assign(config, saved));

  it('picks OpenRouter when a key is set', () => {
    config.openrouterApiKey = 'k';
    config.llmProvider = undefined;
    expect(llmProviders().ocr.id).toBe('openrouter');
    expect(llmProviders().grammar.id).toBe('openrouter');
    expect(llmProviders().comprehension.id).toBe('openrouter');
    expect(llmProviders().hints.id).toBe('openrouter');
  });

  it('keeps Claude Code without a key, or when LLM_PROVIDER asks for it', () => {
    config.openrouterApiKey = '';
    config.llmProvider = undefined;
    expect(llmProviders().ocr.id).toBe('claude_code');
    config.openrouterApiKey = 'k';
    config.llmProvider = 'claude_code';
    expect(llmProviders().exercises.id).toBe('claude_code');
    expect(llmProviders().comprehension.id).toBe('claude_code');
    expect(llmProviders().hints.id).toBe('claude_code');
  });

  it('fails early when OpenRouter is requested without a key', () => {
    config.openrouterApiKey = '';
    config.llmProvider = 'openrouter';
    expect(() => llmProviders()).toThrow('OPENROUTER_API_KEY');
  });
});

describe('openRouterTranscriber', () => {
  it('sends the audio as an input_audio part to the audio model', async () => {
    const { sent, client } = fakeFetch('  Bonjour tout le monde.  ');
    const text = await openRouterTranscriber(client).transcribe(file('a.m4a'));
    expect(text).toBe('Bonjour tout le monde.');
    expect(sent[0]?.body.model).toBe(config.llmAudioModel);
    expect(sent[0]?.body.messages[0]?.content[1]).toEqual({
      type: 'input_audio',
      input_audio: { data: Buffer.from('bytes').toString('base64'), format: 'm4a' },
    });
  });

  it('treats an empty transcript as an error', async () => {
    const { client } = fakeFetch('   ');
    await expect(openRouterTranscriber(client).transcribe(file('a.mp3'))).rejects.toThrow(
      'No speech recognized',
    );
  });

  it('is unavailable without OpenRouter', async () => {
    await expect(unavailableTranscriber.transcribe('a.mp3')).rejects.toThrow('OPENROUTER_API_KEY');
  });
});
