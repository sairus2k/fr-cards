import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, extname, join } from 'node:path';
import { PDFDocument } from 'pdf-lib';
import { ulid } from 'ulid';
import { extractArticle } from '../adapters/article/extract.ts';
import type { ArticleFetcher } from '../adapters/article/types.ts';
import type { GrammarExtractor } from '../adapters/grammar/types.ts';
import type { OcrProvider } from '../adapters/ocr/types.ts';
import type { Transcriber } from '../adapters/transcribe/types.ts';
import { resolveMediaPath, toMediaPath } from '../lib/cache.ts';
import { config } from '../lib/config.ts';
import { currentUnitSource } from './books.ts';
import { buildUid, normalizeCandidate } from './card.ts';
import { addSource, findCardByLemmaPos, getDb, upsertCard } from './db.ts';
import { listAspectsInDependencyOrder } from './grammar.ts';
import { pendingFindings, saveFindings } from './grammar-review.ts';

export interface MaterialOptions {
  cards: boolean;
  test: boolean;
  grammar: boolean;
}

export interface MaterialPage {
  n: number;
  status: 'recognized' | 'failed';
  text: string | null;
  error: string | null;
  file: 'pdf' | 'image';
  /** Pages in the file; null for a PDF that could not be read. */
  pages: number | null;
}

interface PageRow {
  n: number;
  status: MaterialPage['status'];
  text: string | null;
  error: string | null;
  path: string;
  page_count: number | null;
}

function toPage({ path, page_count, ...page }: PageRow): MaterialPage {
  const file = extname(path).toLowerCase() === '.pdf' ? 'pdf' : 'image';
  const pages = file === 'image' ? 1 : page_count ? page_count : null;
  return { ...page, file, pages };
}

/** 0 when pdf-lib cannot read the file; the OCR may still manage it. */
async function pdfPageCount(data: Uint8Array): Promise<number> {
  try {
    const pdf = await PDFDocument.load(data, { ignoreEncryption: true, updateMetadata: false });
    return pdf.getPageCount();
  } catch {
    return 0;
  }
}

/** Counts the pages of PDFs stored before the count existed; returns how many it counted. */
export async function countStoredPdfPages(): Promise<number> {
  const db = getDb();
  const rows = db
    .prepare(
      "SELECT material_id, n, path FROM material_pages WHERE page_count IS NULL AND lower(path) LIKE '%.pdf'",
    )
    .all() as { material_id: string; n: number; path: string }[];
  const update = db.prepare(
    'UPDATE material_pages SET page_count = ? WHERE material_id = ? AND n = ?',
  );
  for (const row of rows) {
    const data = await readFile(resolveMediaPath(row.path)).catch(() => null);
    update.run(data ? await pdfPageCount(data) : 0, row.material_id, row.n);
  }
  return rows.length;
}

/** The comprehension test of a material, once it has been built. */
export interface MaterialTest {
  id: string;
  status: 'active' | 'done';
  size: number;
  correct: number | null;
}

export interface Material {
  id: string;
  kind: 'text' | 'photo';
  source: string;
  book: string | null;
  book_unit: string | null;
  text: string | null;
  options: MaterialOptions;
  status: 'draft' | 'processed';
  new_words: number | null;
  existing_words: number | null;
  /** New and already-known words of this material that still wait for a review decision. */
  pending_cards: number;
  /** Grammar findings of this material that still wait for a review decision. */
  pending_grammar: number;
  test: MaterialTest | null;
  created_at: number;
  processed_at: number | null;
  pages: MaterialPage[];
}

/** An error the caller can show to the user as is; status is the HTTP status it maps to. */
export class MaterialError extends Error {
  readonly status: 404 | 409 | 422 | 502;

  constructor(message: string, status: 404 | 409 | 422 | 502) {
    super(message);
    this.status = status;
  }
}

const PAGE_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.pdf']);
const UNIT_SEPARATOR = ' · ';

/**
 * «Édito A1 · Unité 4, p. 58–59» → book «Édito A1» (the Anki subdeck, as `--book` in the CLI)
 * and unit «Unité 4». A source without the separator is only a book.
 */
export function parseSource(source: string): { book: string; book_unit: string | null } {
  const at = source.indexOf(UNIT_SEPARATOR);
  if (at < 0) return { book: source, book_unit: null };
  const unit = source
    .slice(at + UNIT_SEPARATOR.length)
    .split(',')[0]
    ?.trim();
  return { book: source.slice(0, at).trim(), book_unit: unit || null };
}

interface MaterialRow {
  id: string;
  kind: 'text' | 'photo';
  source: string;
  book: string | null;
  book_unit: string | null;
  text: string | null;
  want_cards: number;
  want_test: number;
  want_grammar: number;
  status: 'draft' | 'processed';
  new_words: number | null;
  existing_words: number | null;
  created_at: number;
  processed_at: number | null;
}

function toMaterial(row: MaterialRow): Material {
  const pages = getDb()
    .prepare(
      'SELECT n, status, text, error, path, page_count FROM material_pages WHERE material_id = ? ORDER BY n',
    )
    .all(row.id)
    .map((p) => toPage(p as PageRow));
  const { pending } = getDb()
    .prepare(
      'SELECT COUNT(*) AS pending FROM material_cards WHERE material_id = ? AND decision IS NULL',
    )
    .get(row.id) as { pending: number };
  const test = getDb()
    .prepare('SELECT id, status, size, correct FROM comprehension_tests WHERE material_id = ?')
    .get(row.id) as MaterialTest | undefined;
  return {
    id: row.id,
    kind: row.kind,
    source: row.source,
    book: row.book,
    book_unit: row.book_unit,
    text: row.text,
    options: {
      cards: !!row.want_cards,
      test: !!row.want_test,
      grammar: !!row.want_grammar,
    },
    status: row.status,
    new_words: row.new_words,
    existing_words: row.existing_words,
    pending_cards: pending,
    pending_grammar: pendingFindings(row.id),
    test: test ?? null,
    created_at: row.created_at,
    processed_at: row.processed_at,
    pages,
  };
}

function loadRow(id: string): MaterialRow {
  const row = getDb().prepare('SELECT * FROM materials WHERE id = ?').get(id) as
    | MaterialRow
    | undefined;
  if (!row) throw new MaterialError('Material not found', 404);
  return row;
}

export function getMaterial(id: string): Material {
  return toMaterial(loadRow(id));
}

export function listMaterials(): Material[] {
  const rows = getDb()
    .prepare('SELECT * FROM materials ORDER BY created_at DESC, id DESC')
    .all() as MaterialRow[];
  return rows.map(toMaterial);
}

/** The unit the learner is working through: the book's cursor, else the latest material's source. */
export function defaultSource(): string {
  const unit = currentUnitSource();
  if (unit) return unit;
  const row = getDb()
    .prepare('SELECT source FROM materials ORDER BY created_at DESC, id DESC LIMIT 1')
    .get() as { source: string } | undefined;
  return row?.source ?? '';
}

export interface CreateMaterialInput {
  kind: 'text' | 'photo';
  source: string;
  text?: string;
  options: MaterialOptions;
}

export function createMaterial(input: CreateMaterialInput): Material {
  const source = input.source.trim();
  if (!source) throw new MaterialError('Source is required', 422);
  const text = input.text?.trim() || null;
  if (input.kind === 'text' && !text) throw new MaterialError('Text is required', 422);
  const { book, book_unit } = parseSource(source);
  const id = ulid();
  getDb()
    .prepare(
      `INSERT INTO materials (id, kind, source, book, book_unit, text, want_cards, want_test, want_grammar, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?)`,
    )
    .run(
      id,
      input.kind,
      source,
      book,
      book_unit,
      input.kind === 'text' ? text : null,
      +input.options.cards,
      +input.options.test,
      +input.options.grammar,
      Date.now(),
    );
  return getMaterial(id);
}

/**
 * Until processing, the source and options can still change, and so can a text draft's text;
 * the book unit follows the source.
 */
export function updateDraft(
  id: string,
  input: { source: string; options: MaterialOptions; text?: string },
): Material {
  const row = loadRow(id);
  if (row.status !== 'draft') throw new MaterialError('Material is already processed', 409);
  const source = input.source.trim();
  if (!source) throw new MaterialError('Source is required', 422);
  if (input.text !== undefined && row.kind !== 'text') {
    throw new MaterialError('Only text materials have text', 422);
  }
  const text = input.text === undefined ? row.text : input.text.trim();
  if (row.kind === 'text' && !text) throw new MaterialError('Text is required', 422);
  const { book, book_unit } = parseSource(source);
  getDb()
    .prepare(
      `UPDATE materials SET source = ?, book = ?, book_unit = ?, text = ?, want_cards = ?, want_test = ?, want_grammar = ?
       WHERE id = ?`,
    )
    .run(
      source,
      book,
      book_unit,
      text,
      +input.options.cards,
      +input.options.test,
      +input.options.grammar,
      id,
    );
  return getMaterial(id);
}

/**
 * Only drafts: a processed material has cards, sources and findings that point back at it.
 * Its pages go with it (ON DELETE CASCADE) and so do their files.
 */
export function deleteDraft(id: string): void {
  if (loadRow(id).status !== 'draft') {
    throw new MaterialError('Only a draft can be deleted', 409);
  }
  getDb().prepare('DELETE FROM materials WHERE id = ?').run(id);
  rmSync(join(config.mediaDir, 'materials', id), { recursive: true, force: true });
}

function requireDraftPhotos(id: string): void {
  const row = loadRow(id);
  if (row.kind !== 'photo') throw new MaterialError('Only photo materials have pages', 409);
  if (row.status !== 'draft') throw new MaterialError('Material is already processed', 409);
}

function pageFilePath(materialId: string, n: number): string {
  const row = getDb()
    .prepare('SELECT path FROM material_pages WHERE material_id = ? AND n = ?')
    .get(materialId, n) as { path: string } | undefined;
  if (!row) throw new MaterialError('Page not found', 404);
  return resolveMediaPath(row.path);
}

async function recognize(filePath: string, ocr: OcrProvider) {
  try {
    return { status: 'recognized' as const, text: await ocr.readText(filePath), error: null };
  } catch (err) {
    return { status: 'failed' as const, text: null, error: (err as Error).message };
  }
}

/** Stores the file and recognizes it; a recognition failure is kept on the page, not thrown. */
export async function addPage(
  materialId: string,
  file: { name: string; data: Uint8Array },
  ocr: OcrProvider,
): Promise<MaterialPage> {
  requireDraftPhotos(materialId);
  const ext = extname(file.name).toLowerCase();
  if (!PAGE_EXTENSIONS.has(ext)) throw new MaterialError('Only JPG, PNG or PDF files', 422);

  const db = getDb();
  const { next } = db
    .prepare('SELECT COALESCE(MAX(n), 0) + 1 AS next FROM material_pages WHERE material_id = ?')
    .get(materialId) as { next: number };
  const dir = join(config.mediaDir, 'materials', materialId);
  mkdirSync(dir, { recursive: true });
  const path = join(dir, `${next}${ext}`);
  writeFileSync(path, file.data);

  const pageCount = ext === '.pdf' ? await pdfPageCount(file.data) : 1;
  const result = await recognize(path, ocr);
  db.prepare(
    'INSERT INTO material_pages (material_id, n, path, status, text, error, page_count) VALUES (?, ?, ?, ?, ?, ?, ?)',
  ).run(materialId, next, toMediaPath(path), result.status, result.text, result.error, pageCount);
  return loadPage(materialId, next);
}

function loadPage(materialId: string, n: number): MaterialPage {
  const row = getDb()
    .prepare(
      'SELECT n, status, text, error, path, page_count FROM material_pages WHERE material_id = ? AND n = ?',
    )
    .get(materialId, n) as PageRow;
  return toPage(row);
}

/** Recognizes one page again; the other pages are left as they are. */
export async function retryPage(
  materialId: string,
  n: number,
  ocr: OcrProvider,
): Promise<MaterialPage> {
  requireDraftPhotos(materialId);
  const result = await recognize(pageFilePath(materialId, n), ocr);
  getDb()
    .prepare(
      'UPDATE material_pages SET status = ?, text = ?, error = ? WHERE material_id = ? AND n = ?',
    )
    .run(result.status, result.text, result.error, materialId, n);
  return loadPage(materialId, n);
}

/** The slow steps of processing, reported as each one starts. */
export type ProcessStage = 'grammar' | 'words';

/**
 * Runs the checked options. Words already in the database only get the material's source:
 * no second card, and the card keeps its deck. New words wait as `pending` cards for review.
 * Grammar findings wait for review too. The comprehension test option is stored and picked up
 * by its own step.
 */
export async function processMaterial(
  id: string,
  ocr: OcrProvider,
  grammar: GrammarExtractor,
  onStage: (stage: ProcessStage) => void = () => {},
): Promise<Material> {
  const row = loadRow(id);
  if (row.status !== 'draft') throw new MaterialError('Material is already processed', 409);

  let text = row.text;
  let grammarText = text ?? '';
  if (row.kind === 'photo') {
    const pages = getMaterial(id).pages;
    if (pages.length === 0) throw new MaterialError('Add at least one page', 422);
    if (pages.some((p) => p.status === 'failed')) {
      throw new MaterialError('Some pages are not recognized; retry them first', 409);
    }
    text = pages.map((p) => p.text).join('\n\n');
    grammarText = pages.map((p) => `[стр. ${p.n}]\n${p.text}`).join('\n\n');
  }

  let findings: Awaited<ReturnType<GrammarExtractor['extract']>> = [];
  if (row.want_grammar) {
    onStage('grammar');
    try {
      findings = await grammar.extract({
        text: grammarText,
        catalog: listAspectsInDependencyOrder().map((a) => ({
          id: a.id,
          title: a.title,
          topic: a.topic,
          level: a.level,
        })),
      });
    } catch (err) {
      throw new MaterialError(`Grammar extraction failed: ${(err as Error).message}`, 502);
    }
  }

  let counts: { fresh: number; existing: number } | null = null;
  if (row.want_cards) {
    let candidates: Awaited<ReturnType<OcrProvider['extractFromText']>>;
    onStage('words');
    try {
      candidates = await ocr.extractFromText(text ?? '');
    } catch (err) {
      throw new MaterialError(`Word extraction failed: ${(err as Error).message}`, 502);
    }
    counts = getDb().transaction(() => {
      const seen = new Set<string>();
      let fresh = 0;
      let existing = 0;
      const link = getDb().prepare(
        'INSERT INTO material_cards (material_id, card_uid, position, existing) VALUES (?, ?, ?, ?)',
      );
      for (const candidate of candidates) {
        const norm = normalizeCandidate(candidate);
        const uid = buildUid(norm.lemma, norm.pos);
        if (seen.has(uid)) continue;
        seen.add(uid);
        const card = findCardByLemmaPos(norm.lemma, norm.pos);
        const isExisting = !!card;
        if (isExisting) {
          existing++;
        } else {
          upsertCard({ ...norm, uid, book: row.book, status: 'pending' });
          fresh++;
        }
        addSource(uid, row.source, !card || card.book === row.book);
        link.run(id, uid, seen.size, +isExisting);
      }
      return { fresh, existing };
    })();
  }

  getDb().transaction(() => {
    getDb()
      .prepare(
        `UPDATE materials SET status = 'processed', text = ?, new_words = ?, existing_words = ?, processed_at = ?
         WHERE id = ?`,
      )
      .run(text, counts?.fresh ?? null, counts?.existing ?? null, Date.now(), id);
    saveFindings(id, findings);
  })();
  return getMaterial(id);
}

export interface LinkArticle {
  title: string;
  text: string;
}

/** Fetches the page and returns its main text; nothing is stored, so a page without text creates no material. */
export async function readLink(url: string, fetcher: ArticleFetcher): Promise<LinkArticle> {
  let parsed: URL;
  try {
    parsed = new URL(url.trim());
  } catch {
    throw new MaterialError('Invalid link', 422);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new MaterialError('Only http and https links', 422);
  }
  let html: string;
  try {
    ({ html } = await fetcher.fetch(parsed.href));
  } catch (err) {
    throw new MaterialError(`Could not load the page: ${(err as Error).message}`, 502);
  }
  const article = extractArticle(html);
  if (!article) throw new MaterialError('No article text found on this page', 422);
  return article;
}

const AUDIO_EXTENSIONS = new Set(['.mp3', '.wav', '.m4a', '.aac', '.ogg', '.flac', '.aiff']);
// The file travels base64-encoded inside one JSON request, and the audio models accept about
// 20 MB of request body; 15 MB of audio is roughly 20 MB once encoded.
export const MAX_AUDIO_BYTES = 15 * 1024 * 1024;

/**
 * Transcribes the audio and returns the text; nothing is stored, so a failed transcription
 * creates no material. The learner reviews the transcript before it becomes a text material.
 */
export async function transcribeAudio(file: File, transcriber: Transcriber): Promise<LinkArticle> {
  const ext = extname(file.name).toLowerCase();
  if (!AUDIO_EXTENSIONS.has(ext)) {
    throw new MaterialError('Only MP3, WAV, M4A, AAC, OGG, FLAC or AIFF files', 422);
  }
  if (file.size > MAX_AUDIO_BYTES) {
    throw new MaterialError('Audio is larger than 15 MB; split it into shorter parts', 422);
  }
  const dir = mkdtempSync(join(tmpdir(), 'fr-cards-audio-'));
  try {
    const path = join(dir, `audio${ext}`);
    writeFileSync(path, new Uint8Array(await file.arrayBuffer()));
    const text = await transcriber.transcribe(path);
    return { title: basename(file.name, extname(file.name)), text };
  } catch (err) {
    throw new MaterialError(`Transcription failed: ${(err as Error).message}`, 502);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
