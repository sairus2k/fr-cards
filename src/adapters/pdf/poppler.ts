import { execa } from 'execa';

/** The file is not a PDF poppler can read: not a PDF at all, truncated or damaged. */
export class PdfReadError extends Error {}

// poppler reads the file from disk page by page: a 200 MB textbook takes under a second and
// about 20 MB of memory, where a JS parser would hold the whole file in the heap.
async function poppler(bin: string, args: string[]): Promise<string> {
  const result = await execa(bin, args, { reject: false, stripFinalNewline: false });
  if (result.exitCode === undefined) {
    throw new Error(`${bin} could not be started (${result.code}); install poppler-utils`);
  }
  if (result.failed) {
    throw new PdfReadError(result.stderr.split('\n').find(Boolean) ?? `${bin} failed`);
  }
  return result.stdout;
}

export async function pdfPageCount(path: string): Promise<number> {
  const info = await poppler('pdfinfo', [path]);
  const pages = Number(/^Pages:\s+(\d+)/m.exec(info)?.[1]);
  if (!pages) throw new PdfReadError('The PDF has no pages');
  return pages;
}

/** The text layer of every page, in page order; a page without one gives an empty string. */
export async function pdfPageTexts(path: string, pageCount: number): Promise<string[]> {
  // pdftotext ends every page, empty ones included, with a form feed.
  const pages = (await poppler('pdftotext', ['-enc', 'UTF-8', path, '-'])).split('\f');
  return Array.from({ length: pageCount }, (_, i) => pages[i]?.trim() ?? '');
}
