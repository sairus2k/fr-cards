import type { ArticleFetcher } from './types.ts';

const TIMEOUT_MS = 15_000;
const MAX_BYTES = 5 * 1024 * 1024;

export const httpArticleFetcher: ArticleFetcher = {
  async fetch(url) {
    const res = await fetch(url, {
      redirect: 'follow',
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { accept: 'text/html,application/xhtml+xml' },
    });
    if (!res.ok) throw new Error(`The page answered ${res.status}`);
    const type = res.headers.get('content-type') ?? '';
    if (!/html|xml/i.test(type)) throw new Error('The link is not a web page');
    const html = await res.text();
    if (html.length > MAX_BYTES) throw new Error('The page is too large');
    return { html };
  },
};
