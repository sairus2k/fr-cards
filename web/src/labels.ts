import type { Material, Page } from './api.ts';

export const POS: Record<string, string> = {
  noun: 'nom',
  verb: 'verbe',
  adj: 'adjectif',
  adv: 'adverbe',
  phrase: 'locution',
};

export const GENDER = { m: 'masculin', f: 'féminin' };

export const STATUS: Record<string, string> = {
  pending: 'на ревью',
  reviewed: 'ждёт отправки',
  enriched: 'ждёт отправки',
  pushed: 'в Anki',
};

/** «Файл 2 · PDF, 6 стр. · распознан»: a file can hold several pages, so it is not «стр. 2». */
export function fileLabel(page: Page): string {
  const kind = page.file === 'image' ? 'фото' : page.pages ? `PDF, ${page.pages} стр.` : 'PDF';
  return `Файл ${page.n} · ${kind} · ${page.status === 'recognized' ? 'распознан' : 'не распознан'}`;
}

/** A PDF whose pages could not be counted counts as one. */
export function pageTotal(pages: readonly Page[]): number {
  return pages.reduce((sum, p) => sum + (p.pages ?? 1), 0);
}

/** What the material was made from: its text, or the kinds of files uploaded for it. */
export function materialKindLabel(material: Material): string {
  if (material.kind === 'text') return 'Текст';
  const pdf = material.pages.some((p) => p.file === 'pdf');
  const image = material.pages.some((p) => p.file === 'image');
  return pdf && image ? 'Фото и PDF' : pdf ? 'PDF' : 'Фото';
}
