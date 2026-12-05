import type Database from 'better-sqlite3';
import { getDb } from './db.ts';
import { GRAMMAR_CATALOG } from './grammar-catalog.ts';

export type CefrLevel = 'A1' | 'A2' | 'B1';
export type AspectKind = 'rule' | 'lexis';

/** One rule or lexical group at one CEFR level; topic and category are titles. */
export interface GrammarAspect {
  id: string;
  title: string;
  topic: string;
  category: string;
  level: CefrLevel;
  kind: AspectKind;
  prerequisites: readonly string[];
}

const byLevelThenId = (a: GrammarAspect, b: GrammarAspect) =>
  a.level.localeCompare(b.level) || a.id.localeCompare(b.id);

/**
 * Orders aspects so each comes after its prerequisites. Throws on a duplicate id, an unknown
 * prerequisite or a cycle, which is how the seed is validated before anything is written.
 */
export function sortByDependencies(aspects: readonly GrammarAspect[]): GrammarAspect[] {
  const byId = new Map<string, GrammarAspect>();
  for (const a of aspects) {
    if (byId.has(a.id)) throw new Error(`Grammar catalog: duplicate aspect id "${a.id}"`);
    byId.set(a.id, a);
  }
  const done = new Set<string>();
  const path: string[] = [];
  const order: GrammarAspect[] = [];
  const visit = (aspect: GrammarAspect) => {
    if (done.has(aspect.id)) return;
    const start = path.indexOf(aspect.id);
    if (start >= 0) {
      const cycle = [...path.slice(start), aspect.id].join(' → ');
      throw new Error(`Grammar catalog: dependency cycle ${cycle}`);
    }
    path.push(aspect.id);
    const prerequisites = aspect.prerequisites.map((id) => {
      const p = byId.get(id);
      if (!p) throw new Error(`Grammar catalog: "${aspect.id}" requires unknown aspect "${id}"`);
      return p;
    });
    for (const p of prerequisites.sort(byLevelThenId)) visit(p);
    path.pop();
    done.add(aspect.id);
    order.push(aspect);
  };
  for (const a of [...aspects].sort(byLevelThenId)) visit(a);
  return order;
}

/** Loads the catalog; seeded aspects are overwritten, so a catalog fix reaches existing databases. */
export function seedGrammarCatalog(aspects: readonly GrammarAspect[] = GRAMMAR_CATALOG): void {
  const ordered = sortByDependencies(aspects);
  const db = getDb();
  db.transaction(() => {
    for (const a of ordered) writeAspect(db, a);
  })();
}

/** Adds an aspect found outside the catalog, creating its topic and category if they are new. */
export function addAspect(aspect: GrammarAspect): void {
  const db = getDb();
  const exists = db.prepare('SELECT 1 FROM grammar_aspects WHERE id = ?');
  db.transaction(() => {
    if (exists.get(aspect.id)) {
      throw new Error(`Grammar catalog: aspect "${aspect.id}" already exists`);
    }
    for (const id of aspect.prerequisites) {
      if (!exists.get(id)) {
        throw new Error(`Grammar catalog: "${aspect.id}" requires unknown aspect "${id}"`);
      }
    }
    writeAspect(db, aspect);
  })();
}

export function listAspectsInDependencyOrder(): GrammarAspect[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT a.id, a.title, t.title AS topic, c.title AS category, a.level, a.kind
       FROM grammar_aspects a
       JOIN grammar_topics t ON t.id = a.topic_id
       JOIN grammar_categories c ON c.id = t.category_id`,
    )
    .all() as Omit<GrammarAspect, 'prerequisites'>[];
  const links = db
    .prepare('SELECT aspect_id, prerequisite_id FROM grammar_aspect_prerequisites')
    .all() as { aspect_id: string; prerequisite_id: string }[];
  const prerequisites = new Map<string, string[]>();
  for (const l of links) {
    prerequisites.set(l.aspect_id, [...(prerequisites.get(l.aspect_id) ?? []), l.prerequisite_id]);
  }
  return sortByDependencies(
    rows.map((r) => ({ ...r, prerequisites: prerequisites.get(r.id) ?? [] })),
  );
}

export function slug(title: string): string {
  return title
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-|-$/g, '');
}

// Prerequisites must already be stored: callers write aspects in dependency order.
function writeAspect(db: Database.Database, a: GrammarAspect): void {
  db.prepare(
    'INSERT INTO grammar_categories (id, title) VALUES (?, ?) ON CONFLICT(title) DO NOTHING',
  ).run(slug(a.category), a.category);
  const { id: categoryId } = db
    .prepare('SELECT id FROM grammar_categories WHERE title = ?')
    .get(a.category) as { id: string };
  db.prepare(
    'INSERT INTO grammar_topics (id, title, category_id) VALUES (?, ?, ?) ON CONFLICT(title) DO NOTHING',
  ).run(slug(a.topic), a.topic, categoryId);
  const { id: topicId } = db
    .prepare('SELECT id FROM grammar_topics WHERE title = ?')
    .get(a.topic) as {
    id: string;
  };
  db.prepare(
    `INSERT INTO grammar_aspects (id, title, topic_id, level, kind) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       title = excluded.title, topic_id = excluded.topic_id,
       level = excluded.level, kind = excluded.kind`,
  ).run(a.id, a.title, topicId, a.level, a.kind);
  db.prepare('DELETE FROM grammar_aspect_prerequisites WHERE aspect_id = ?').run(a.id);
  const link = db.prepare(
    'INSERT INTO grammar_aspect_prerequisites (aspect_id, prerequisite_id) VALUES (?, ?)',
  );
  for (const p of a.prerequisites) link.run(a.id, p);
}
