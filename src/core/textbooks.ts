import { appendFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { ulid } from 'ulid';
import { PdfReadError, pdfPageCount, pdfPageTexts } from '../adapters/pdf/poppler.ts';
import { resolveMediaPath, toMediaPath } from '../lib/cache.ts';
import { config } from '../lib/config.ts';
import { getDb } from './db.ts';

// Cloudflare refuses request bodies over 100 MB, so the PWA sends a textbook in parts this
// size; the web client uses the same number.
export const PART_BYTES = 16 * 1024 * 1024;

// A page carrying only a printed page number or a running header has no usable text layer.
const MIN_TEXT_CHARS = 16;

export interface Textbook {
  id: string;
  name: string;
  size: number;
  received: number;
  status: 'uploading' | 'ready';
  page_count: number | null;
  created_at: number;
  /** Pages to recognize another way, such as scanned ones. */
  pages_without_text: number[];
}

/** An error the caller can show to the user as is; status is the HTTP status it maps to. */
export class TextbookError extends Error {
  readonly status: 404 | 409 | 422;

  constructor(message: string, status: 404 | 409 | 422) {
    super(message);
    this.status = status;
  }
}

interface TextbookRow {
  id: string;
  name: string;
  path: string;
  size: number;
  received: number;
  status: Textbook['status'];
  page_count: number | null;
  created_at: number;
}

function loadRow(id: string): TextbookRow {
  const row = getDb().prepare('SELECT * FROM textbooks WHERE id = ?').get(id) as
    | TextbookRow
    | undefined;
  if (!row) throw new TextbookError('Textbook not found', 404);
  return row;
}

export function getTextbook(id: string): Textbook {
  const { path: _, ...row } = loadRow(id);
  const blank = getDb()
    .prepare('SELECT n FROM textbook_pages WHERE textbook_id = ? AND has_text = 0 ORDER BY n')
    .all(id) as { n: number }[];
  return { ...row, pages_without_text: blank.map((p) => p.n) };
}

export function startTextbook(input: { name: string; size: number }): Textbook {
  const name = input.name.trim();
  if (extname(name).toLowerCase() !== '.pdf') throw new TextbookError('Only PDF files', 422);
  if (!Number.isInteger(input.size) || input.size <= 0) {
    throw new TextbookError('The file is empty', 422);
  }
  const id = ulid();
  const dir = join(config.dataDir, 'textbooks');
  mkdirSync(dir, { recursive: true });
  const path = join(dir, `${id}.pdf`);
  writeFileSync(path, new Uint8Array());
  getDb()
    .prepare(
      `INSERT INTO textbooks (id, name, path, size, received, status, created_at)
       VALUES (?, ?, ?, ?, 0, 'uploading', ?)`,
    )
    .run(id, name, toMediaPath(path), input.size, Date.now());
  return getTextbook(id);
}

/**
 * Appends a part sent at `offset`. A part for any other offset than the bytes received so far
 * is refused with 409, and the textbook it returns says where to resume.
 * Synchronous on purpose: check, append and count cannot interleave with another part.
 */
export function appendTextbookPart(id: string, offset: number, data: Uint8Array): Textbook {
  const row = loadRow(id);
  if (row.status !== 'uploading') throw new TextbookError('The upload is already finished', 409);
  if (offset !== row.received) {
    throw new TextbookError(`Expected the part at byte ${row.received}`, 409);
  }
  if (data.byteLength === 0 || data.byteLength > PART_BYTES) {
    throw new TextbookError('A part must hold 1 byte to 16 MB', 422);
  }
  if (row.received + data.byteLength > row.size) {
    throw new TextbookError('The parts are larger than the file', 422);
  }
  appendFileSync(resolveMediaPath(row.path), data);
  getDb()
    .prepare('UPDATE textbooks SET received = ? WHERE id = ?')
    .run(row.received + data.byteLength, id);
  return getTextbook(id);
}

function discard(row: TextbookRow): void {
  getDb().prepare('DELETE FROM textbooks WHERE id = ?').run(row.id);
  rmSync(resolveMediaPath(row.path), { force: true });
}

/**
 * Once every byte is in, reads the page count and the text layer of every page. A file poppler
 * cannot read is not a usable PDF: it is deleted with its row, so nothing of it is kept.
 */
export async function finishTextbook(id: string): Promise<Textbook> {
  const row = loadRow(id);
  if (row.status === 'ready') return getTextbook(id);
  if (row.received !== row.size) {
    throw new TextbookError(`Only ${row.received} of ${row.size} bytes received`, 409);
  }
  const path = resolveMediaPath(row.path);
  let texts: string[];
  try {
    texts = await pdfPageTexts(path, await pdfPageCount(path));
  } catch (err) {
    if (!(err instanceof PdfReadError)) throw err;
    discard(row);
    throw new TextbookError(`Not a PDF or the PDF is damaged: ${err.message}`, 422);
  }
  const db = getDb();
  db.transaction(() => {
    const insert = db.prepare(
      'INSERT INTO textbook_pages (textbook_id, n, text, has_text) VALUES (?, ?, ?, ?)',
    );
    for (const [i, text] of texts.entries()) {
      insert.run(id, i + 1, text, +(text.replace(/\s/g, '').length >= MIN_TEXT_CHARS));
    }
    db.prepare("UPDATE textbooks SET status = 'ready', page_count = ? WHERE id = ?").run(
      texts.length,
      id,
    );
  })();
  return getTextbook(id);
}
