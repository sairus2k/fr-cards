import type { Article } from './types.ts';

// Shorter than this is a navigation stub or a paywall, not an article worth turning into cards.
const MIN_TEXT_LENGTH = 80;

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  laquo: '«',
  raquo: '»',
  hellip: '…',
  rsquo: '’',
  lsquo: '‘',
  ndash: '–',
  oelig: 'œ',
  OElig: 'Œ',
  ccedil: 'ç',
  Ccedil: 'Ç',
  euro: '€',
  mdash: '—',
};

const ACCENTS: Record<string, string> = {
  grave: '\u0300',
  acute: '\u0301',
  circ: '\u0302',
  uml: '\u0308',
};

function decode(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name: string) => {
    if (name.startsWith('#')) {
      const code =
        name[1]?.toLowerCase() === 'x' ? parseInt(name.slice(2), 16) : Number(name.slice(1));
      return Number.isFinite(code) && code > 0 && code < 0x110000
        ? String.fromCodePoint(code)
        : whole;
    }
    if (name in ENTITIES) return ENTITIES[name] ?? whole;
    const accented = name.match(/^([a-z])(grave|acute|circ|uml)$/i);
    if (accented)
      return `${accented[1]}${ACCENTS[accented[2]?.toLowerCase() ?? ''] ?? ''}`.normalize('NFC');
    return ENTITIES[name.toLowerCase()] ?? whole;
  });
}

const clean = (s: string) =>
  decode(s.replace(/<[^>]*>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();

function pageTitle(html: string): string {
  const og = html.match(/<meta[^>]+property=["']og:title["'][^>]*>/i)?.[0];
  const ogContent = og?.match(/content=["']([^"']*)["']/i)?.[1];
  const title = ogContent ?? html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? '';
  return clean(title);
}

/**
 * Takes the text blocks (paragraphs, headings, list items) of the page's `<article>`, else `<main>`,
 * else `<body>`, after dropping scripts, styles and page chrome. Returns null if too little is left.
 */
export function extractArticle(html: string): Article | null {
  const stripped = html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(
      /<(script|style|noscript|svg|nav|header|footer|aside|form|iframe)\b[\s\S]*?<\/\1>/gi,
      '',
    );
  const scope =
    stripped.match(/<article\b[^>]*>([\s\S]*)<\/article>/i)?.[1] ??
    stripped.match(/<main\b[^>]*>([\s\S]*)<\/main>/i)?.[1] ??
    stripped;

  const blocks: string[] = [];
  for (const m of scope.matchAll(/<(p|h[1-6]|li|blockquote)\b[^>]*>([\s\S]*?)<\/\1>/gi)) {
    const block = clean(m[2] ?? '');
    if (block) blocks.push(block);
  }
  const text = blocks.join('\n\n');
  if (text.length < MIN_TEXT_LENGTH) return null;
  return { title: pageTitle(html), text };
}
