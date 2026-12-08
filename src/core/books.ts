import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { ulid } from 'ulid';
import type { OcrProvider } from '../adapters/ocr/types.ts';
import { getDb } from './db.ts';
import { listAspectsInDependencyOrder } from './grammar.ts';
import { aspectStates, getGoal, loadProgress } from './grammar-progress.ts';

export interface BookUnit {
  n: number;
  label: string;
  title: string | null;
  state: 'past' | 'current' | 'future';
  aspects: { id: string; title: string }[];
  /** Planned grammar that fits no catalog aspect. */
  unmatched: string[];
  /** Past units: planned aspects still open under the progress rules. */
  unclosed?: number;
  /** Current unit: work waiting in it. */
  pending?: {
    words: number;
    /** Grammar findings of the unit's materials that wait for review. */
    grammar_topics: number;
    /** The material to open the grammar review on, when there are findings. */
    grammar_material: string | null;
    tests: number;
    /** The oldest material whose test is still to take. */
    test_material: string | null;
  };
}

export interface Book {
  id: string;
  title: string;
  current_unit: number;
  units: BookUnit[];
  /** Aspects planned only for units after the cursor, with the unit where each opens. */
  later: { aspect_id: string; unit_n: number; unit_label: string }[];
}

/** An error the caller can show to the user as is; status is the HTTP status it maps to. */
export class BookError extends Error {
  readonly status: 404 | 409 | 422 | 502;

  constructor(message: string, status: 404 | 409 | 422 | 502) {
    super(message);
    this.status = status;
  }
}

const PAGE_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.pdf']);

export interface TocInput {
  title: string;
  text?: string;
  files?: { name: string; data: Uint8Array }[];
}

async function readToc(input: TocInput, ocr: OcrProvider): Promise<string> {
  const files = input.files ?? [];
  if (files.length === 0) return input.text?.trim() ?? '';
  for (const f of files) {
    if (!PAGE_EXTENSIONS.has(extname(f.name).toLowerCase())) {
      throw new BookError('Only JPG, PNG or PDF files', 422);
    }
  }
  const dir = mkdtempSync(join(tmpdir(), 'fr-cards-toc-'));
  try {
    const parts: string[] = [];
    for (const [i, f] of files.entries()) {
      const path = join(dir, `${i}${extname(f.name).toLowerCase()}`);
      writeFileSync(path, f.data);
      try {
        parts.push(await ocr.readText(path));
      } catch (err) {
        throw new BookError(`Page ${i + 1} not recognized: ${(err as Error).message}`, 502);
      }
    }
    return parts.join('\n\n');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Creates the book and its ordered units from a table of contents (text or photo pages).
 * Nothing but the plan is stored: cards and topics of a unit appear when the cursor reaches it.
 * Ids the model invented are reported as unmatched, like grammar that fits no aspect.
 */
export async function createBook(input: TocInput, ocr: OcrProvider): Promise<Book> {
  const title = input.title.trim();
  if (!title) throw new BookError('Title is required', 422);
  const db = getDb();
  if (db.prepare('SELECT 1 FROM books WHERE title = ?').get(title)) {
    throw new BookError('A book with this title already exists', 409);
  }
  const text = await readToc(input, ocr);
  if (!text) throw new BookError('Table of contents is required', 422);

  const aspects = listAspectsInDependencyOrder();
  const known = new Set(aspects.map((a) => a.id));
  let units: Awaited<ReturnType<OcrProvider['parseToc']>>;
  try {
    units = await ocr.parseToc(
      text,
      aspects.map((a) => ({ id: a.id, title: a.title, level: a.level })),
    );
  } catch (err) {
    throw new BookError(`Table of contents not parsed: ${(err as Error).message}`, 502);
  }
  if (units.length === 0) throw new BookError('No units found in the table of contents', 422);

  const id = ulid();
  db.transaction(() => {
    db.prepare('INSERT INTO books (id, title, created_at) VALUES (?, ?, ?)').run(
      id,
      title,
      Date.now(),
    );
    const insertUnit = db.prepare(
      'INSERT INTO book_units (book_id, n, label, title, unmatched) VALUES (?, ?, ?, ?, ?)',
    );
    const insertAspect = db.prepare(
      'INSERT OR IGNORE INTO book_unit_aspects (book_id, unit_n, aspect_id) VALUES (?, ?, ?)',
    );
    for (const [i, unit] of units.entries()) {
      const n = i + 1;
      const unmatched = [...unit.unmatched, ...unit.aspects.filter((a) => !known.has(a))];
      insertUnit.run(id, n, unit.label, unit.title, JSON.stringify(unmatched));
      for (const aspectId of unit.aspects) {
        if (known.has(aspectId)) insertAspect.run(id, n, aspectId);
      }
    }
  })();
  return getBook(id);
}

interface UnitRow {
  n: number;
  label: string;
  title: string | null;
  unmatched: string;
}

function pendingWork(bookTitle: string, label: string): NonNullable<BookUnit['pending']> {
  const db = getDb();
  const prefix = `${bookTitle} · ${label}`;
  // A source is "Book · Unité 4" optionally followed by ", p. 58–59".
  const { words } = db
    .prepare(
      `SELECT COUNT(DISTINCT c.uid) AS words FROM cards c JOIN sources s ON s.card_uid = c.uid
       WHERE c.status = 'pending'
         AND (s.source = @prefix OR substr(s.source, 1, length(@prefix) + 1) = @prefix || ',')`,
    )
    .get({ prefix }) as { words: number };
  // A test waits until it is finished; one that was never opened counts too.
  const tests = db
    .prepare(
      `SELECT COUNT(*) AS tests, MIN(m.created_at || m.id) AS first, m.id
       FROM materials m LEFT JOIN comprehension_tests t ON t.material_id = m.id
       WHERE m.status = 'processed' AND m.want_test = 1 AND m.book = ? AND m.book_unit = ?
         AND (t.status IS NULL OR t.status = 'active')`,
    )
    .get(bookTitle, label) as { tests: number; first: string | null; id: string | null };
  const grammar = db
    .prepare(
      `SELECT COUNT(*) AS topics, MIN(m.created_at || m.id) AS first, m.id
       FROM grammar_findings f JOIN materials m ON m.id = f.material_id
       WHERE f.decision IS NULL AND m.book = ? AND m.book_unit = ?`,
    )
    .get(bookTitle, label) as { topics: number; first: string | null; id: string | null };
  return {
    words,
    grammar_topics: grammar.topics,
    grammar_material: grammar.topics > 0 ? grammar.id : null,
    tests: tests.tests,
    test_material: tests.tests > 0 ? tests.id : null,
  };
}

export function getBook(id: string): Book {
  const db = getDb();
  const book = db.prepare('SELECT id, title, current_unit FROM books WHERE id = ?').get(id) as
    | { id: string; title: string; current_unit: number }
    | undefined;
  if (!book) throw new BookError('Book not found', 404);

  const catalog = listAspectsInDependencyOrder();
  const titles = new Map(catalog.map((a) => [a.id, a.title]));
  const states = aspectStates(catalog, loadProgress(), getGoal()?.level ?? 'B1');
  const planned = db
    .prepare('SELECT unit_n, aspect_id FROM book_unit_aspects WHERE book_id = ?')
    .all(id) as { unit_n: number; aspect_id: string }[];
  const rows = db
    .prepare('SELECT n, label, title, unmatched FROM book_units WHERE book_id = ? ORDER BY n')
    .all(id) as UnitRow[];

  const firstUnit = new Map<string, number>();
  for (const p of [...planned].sort((a, b) => a.unit_n - b.unit_n)) {
    if (!firstUnit.has(p.aspect_id)) firstUnit.set(p.aspect_id, p.unit_n);
  }

  const units = rows.map((row): BookUnit => {
    const state =
      row.n < book.current_unit ? 'past' : row.n === book.current_unit ? 'current' : 'future';
    const ids = planned.filter((p) => p.unit_n === row.n).map((p) => p.aspect_id);
    const unit: BookUnit = {
      n: row.n,
      label: row.label,
      title: row.title,
      state,
      aspects: ids.map((a) => ({ id: a, title: titles.get(a) ?? a })),
      unmatched: JSON.parse(row.unmatched) as string[],
    };
    if (state === 'past') {
      // Out-of-reach aspects (above the goal level) cannot be closed yet, so they don't count.
      unit.unclosed = ids.filter((a) => {
        const kind = states.get(a)?.kind;
        return kind !== 'closed' && kind !== 'above_goal';
      }).length;
    }
    if (state === 'current') unit.pending = pendingWork(book.title, row.label);
    return unit;
  });

  const later = [...firstUnit]
    .filter(([, n]) => n > book.current_unit)
    .map(([aspect_id, unit_n]) => ({
      aspect_id,
      unit_n,
      unit_label: units[unit_n - 1]?.label ?? '',
    }));
  return { id: book.id, title: book.title, current_unit: book.current_unit, units, later };
}

/** The book being worked through: the one added last. */
export function currentBook(): Book | null {
  const row = getDb()
    .prepare('SELECT id FROM books ORDER BY created_at DESC, id DESC LIMIT 1')
    .get() as { id: string } | undefined;
  return row ? getBook(row.id) : null;
}

/** Moves the cursor to the next unit. */
export function advanceBook(id: string): Book {
  const book = getBook(id);
  if (book.current_unit >= book.units.length) {
    throw new BookError('The book is already at its last unit', 409);
  }
  getDb().prepare('UPDATE books SET current_unit = current_unit + 1 WHERE id = ?').run(id);
  return getBook(id);
}

/** Puts the cursor on any unit, earlier ones included: it only decides which units are reached. */
export function moveBookCursor(id: string, unit: number): Book {
  const book = getBook(id);
  if (!Number.isInteger(unit) || unit < 1 || unit > book.units.length) {
    throw new BookError(`Unit must be between 1 and ${book.units.length}`, 422);
  }
  getDb().prepare('UPDATE books SET current_unit = ? WHERE id = ?').run(unit, id);
  return getBook(id);
}

/** «Book · Unité N» of the cursor, the prefix of a material's source. */
export function currentUnitSource(): string | null {
  const book = currentBook();
  const unit = book?.units[(book?.current_unit ?? 0) - 1];
  return book && unit ? `${book.title} · ${unit.label}` : null;
}
