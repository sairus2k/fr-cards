import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { GrammarAspect } from './grammar.ts';

let tempDir: string;
let prevCwd: string;

beforeAll(() => {
  prevCwd = process.cwd();
  tempDir = mkdtempSync(join(tmpdir(), 'fr-cards-grammar-test-'));
  cpSync(join(prevCwd, 'migrations'), join(tempDir, 'migrations'), { recursive: true });
  process.chdir(tempDir);
});

afterAll(() => {
  process.chdir(prevCwd);
  rmSync(tempDir, { recursive: true, force: true });
});

// config resolves the database path from cwd when first imported, so import after chdir.
async function setup() {
  const db = await import('./db.ts');
  db.migrate();
  return { ...db, ...(await import('./grammar.ts')), ...(await import('./grammar-catalog.ts')) };
}

function aspect(id: string, prerequisites: string[] = []): GrammarAspect {
  return { id, title: id, topic: 'T', category: 'C', level: 'A1', kind: 'rule', prerequisites };
}

function dump(db: import('better-sqlite3').Database) {
  return [
    'grammar_categories',
    'grammar_topics',
    'grammar_aspects',
    'grammar_aspect_prerequisites',
  ].map((t) => db.prepare(`SELECT * FROM ${t} ORDER BY 1, 2`).all());
}

function expectDependencyOrder(aspects: GrammarAspect[]) {
  const position = new Map(aspects.map((a, i) => [a.id, i]));
  for (const a of aspects) {
    for (const p of a.prerequisites) expect(position.get(p)).toBeLessThan(position.get(a.id)!);
  }
}

describe('sortByDependencies', () => {
  it('rejects an unknown prerequisite by name', async () => {
    const { sortByDependencies } = await setup();
    expect(() => sortByDependencies([aspect('a', ['ghost'])])).toThrow(
      'Grammar catalog: "a" requires unknown aspect "ghost"',
    );
  });

  it('rejects a cycle and shows its path', async () => {
    const { sortByDependencies } = await setup();
    const cyclic = [aspect('a', ['c']), aspect('b', ['a']), aspect('c', ['b']), aspect('d')];
    expect(() => sortByDependencies(cyclic)).toThrow(
      'Grammar catalog: dependency cycle a → c → b → a',
    );
  });

  it('rejects a duplicate id', async () => {
    const { sortByDependencies } = await setup();
    expect(() => sortByDependencies([aspect('a'), aspect('a')])).toThrow(
      'Grammar catalog: duplicate aspect id "a"',
    );
  });

  it('puts prerequisites first and breaks ties by level, then id', async () => {
    const { sortByDependencies } = await setup();
    const b1 = { ...aspect('b'), level: 'B1' as const };
    const sorted = sortByDependencies([aspect('d'), b1, aspect('c'), aspect('a', ['b'])]);
    expect(sorted.map((a) => a.id)).toEqual(['b', 'a', 'c', 'd']);
  });
});

describe('grammar catalog in the database', () => {
  it('refuses an invalid seed and writes nothing', async () => {
    const { getDb, seedGrammarCatalog } = await setup();
    expect(() => seedGrammarCatalog([aspect('a'), aspect('b', ['ghost'])])).toThrow(/unknown/);
    expect(() => seedGrammarCatalog([aspect('a', ['b']), aspect('b', ['a'])])).toThrow(/cycle/);
    expect(dump(getDb()).flat()).toEqual([]);
  });

  it('seeds every aspect of the catalog with its prerequisites, idempotently', async () => {
    const { getDb, seedGrammarCatalog, listAspectsInDependencyOrder, GRAMMAR_CATALOG } =
      await setup();
    seedGrammarCatalog();
    const first = dump(getDb());
    seedGrammarCatalog();
    expect(dump(getDb())).toEqual(first);

    const stored = listAspectsInDependencyOrder();
    expect(stored).toHaveLength(GRAMMAR_CATALOG.length);
    const normalize = (a: GrammarAspect) => ({ ...a, prerequisites: [...a.prerequisites].sort() });
    expect(stored.map(normalize).sort((a, b) => a.id.localeCompare(b.id))).toEqual(
      GRAMMAR_CATALOG.map(normalize).sort((a, b) => a.id.localeCompare(b.id)),
    );
    expect(stored.find((a) => a.id === 'pc.accord-cod')).toMatchObject({
      topic: 'Passé composé',
      category: 'Temps et modes',
      level: 'B1',
      kind: 'rule',
    });
    expectDependencyOrder(stored);
  });

  it('adds a topic and an aspect outside the catalog at runtime', async () => {
    const { addAspect, getDb, listAspectsInDependencyOrder, seedGrammarCatalog } = await setup();
    seedGrammarCatalog();
    const ordinals: GrammarAspect = {
      id: 'nombres-ordinaux',
      title: 'Premier, deuxième…',
      topic: 'Nombres ordinaux',
      category: 'Nom et déterminants',
      level: 'A1',
      kind: 'lexis',
      prerequisites: ['nombre'],
    };
    addAspect(ordinals);

    const stored = listAspectsInDependencyOrder();
    expect(stored.find((a) => a.id === 'nombres-ordinaux')).toEqual(ordinals);
    expectDependencyOrder(stored);
    expect(
      getDb()
        .prepare('SELECT id, category_id FROM grammar_topics WHERE title = ?')
        .get('Nombres ordinaux'),
    ).toEqual({ id: 'nombres-ordinaux', category_id: 'nom-et-determinants' });

    seedGrammarCatalog();
    expect(listAspectsInDependencyOrder().some((a) => a.id === 'nombres-ordinaux')).toBe(true);

    expect(() => addAspect(ordinals)).toThrow('aspect "nombres-ordinaux" already exists');
    expect(() => addAspect({ ...ordinals, id: 'other', prerequisites: ['ghost'] })).toThrow(
      '"other" requires unknown aspect "ghost"',
    );
  });
});
