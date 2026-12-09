import type { GrammarFinding } from '../adapters/grammar/types.ts';
import { currentBook } from './books.ts';
import { buildUid } from './card.ts';
import { addSource, findCardByLemmaPos, getDb, upsertCard } from './db.ts';
import { addAspect, type CefrLevel, listAspectsInDependencyOrder, slug } from './grammar.ts';
import { type AspectState, aspectStates, getGoal, loadProgress } from './grammar-progress.ts';

export type FindingGroup = 'new_topic' | 'new_aspect' | 'known' | 'above_goal' | 'not_in_catalog';

/** The order screen 7 lists the groups in. */
export const GROUP_ORDER: readonly FindingGroup[] = [
  'new_topic',
  'new_aspect',
  'known',
  'above_goal',
  'not_in_catalog',
];

export interface FindingView {
  id: number;
  group: FindingGroup;
  aspect: { id: string; title: string; topic: string; level: CefrLevel; closed: boolean } | null;
  /** The grammar point as the model named it; set only for findings not in the catalog. */
  phrase: string | null;
  quote: string;
  page: number | null;
}

export interface GrammarReview {
  material: { id: string; source: string } | null;
  items: FindingView[];
}

export type FindingAction = 'topic' | 'lexis';

/** An error the caller can show to the user as is; status is the HTTP status it maps to. */
export class GrammarReviewError extends Error {
  readonly status: 404 | 409 | 422;

  constructor(message: string, status: 404 | 409 | 422) {
    super(message);
    this.status = status;
  }
}

/** Findings of unknown ids are kept as not-in-catalog ones, named by the model's phrase. */
export function saveFindings(materialId: string, findings: readonly GrammarFinding[]): void {
  const db = getDb();
  const known = new Set(listAspectsInDependencyOrder().map((a) => a.id));
  const insert = db.prepare(
    'INSERT INTO grammar_findings (material_id, aspect_id, phrase, quote, page) VALUES (?, ?, ?, ?, ?)',
  );
  const seen = new Set<string>();
  db.transaction(() => {
    for (const f of findings) {
      const aspectId = f.aspect_id && known.has(f.aspect_id) ? f.aspect_id : null;
      const phrase = aspectId ? null : (f.phrase?.trim() || f.aspect_id || '').trim();
      const key = aspectId ?? `phrase:${phrase?.toLowerCase()}`;
      if (!phrase && !aspectId) continue;
      if (seen.has(key)) continue;
      seen.add(key);
      insert.run(materialId, aspectId, phrase, f.quote.trim(), f.page ?? null);
    }
  })();
}

/**
 * Aspects a material has opened, with their sources. A deferred source only counts once the
 * aspect is no longer above the goal.
 */
export function openedAspectSources(
  states: ReadonlyMap<string, AspectState>,
): Map<string, string[]> {
  const rows = getDb()
    .prepare('SELECT aspect_id, source, deferred FROM grammar_aspect_sources ORDER BY rowid')
    .all() as { aspect_id: string; source: string; deferred: number }[];
  const opened = new Map<string, string[]>();
  for (const r of rows) {
    if (r.deferred && states.get(r.aspect_id)?.kind === 'above_goal') continue;
    opened.set(r.aspect_id, [...(opened.get(r.aspect_id) ?? []), r.source]);
  }
  return opened;
}

function context() {
  const catalog = listAspectsInDependencyOrder();
  const progress = loadProgress();
  const states = aspectStates(catalog, progress, getGoal()?.level ?? 'B1');
  const opened = openedAspectSources(states);
  const byId = new Map(catalog.map((a) => [a.id, a]));

  const openTopics = new Set<string>();
  const book = currentBook();
  const planned = (book?.units ?? [])
    .filter((u) => u.n <= (book?.current_unit ?? 0))
    .flatMap((u) => u.aspects.map((a) => a.id));
  for (const id of [...progress.keys(), ...opened.keys(), ...planned]) {
    const aspect = byId.get(id);
    if (aspect) openTopics.add(aspect.topic);
  }
  return { byId, states, opened, progress, openTopics };
}

type Context = ReturnType<typeof context>;

function groupOf(ctx: Context, aspectId: string): FindingGroup {
  const aspect = ctx.byId.get(aspectId);
  const state = ctx.states.get(aspectId);
  if (!aspect || !state) return 'not_in_catalog';
  if (state.kind === 'above_goal') return 'above_goal';
  if (ctx.progress.has(aspectId) || ctx.opened.has(aspectId)) return 'known';
  return ctx.openTopics.has(aspect.topic) ? 'new_aspect' : 'new_topic';
}

interface FindingRow {
  id: number;
  material_id: string;
  aspect_id: string | null;
  phrase: string | null;
  quote: string;
  page: number | null;
}

function pendingRows(materialId: string): FindingRow[] {
  return getDb()
    .prepare(
      'SELECT * FROM grammar_findings WHERE material_id = ? AND decision IS NULL ORDER BY id',
    )
    .all(materialId) as FindingRow[];
}

/** The findings of one material, or of the oldest material that still has some, in screen order. */
export function getGrammarReview(materialId?: string): GrammarReview {
  const db = getDb();
  const material = (
    materialId
      ? db.prepare('SELECT id, source FROM materials WHERE id = ?').get(materialId)
      : db
          .prepare(
            `SELECT m.id, m.source FROM materials m
             WHERE EXISTS (SELECT 1 FROM grammar_findings f WHERE f.material_id = m.id AND f.decision IS NULL)
             ORDER BY m.created_at, m.id LIMIT 1`,
          )
          .get()
  ) as { id: string; source: string } | undefined;
  if (!material) {
    if (materialId) throw new GrammarReviewError('Material not found', 404);
    return { material: null, items: [] };
  }
  const ctx = context();
  const items = pendingRows(material.id).map((row): FindingView => {
    const aspect = row.aspect_id ? ctx.byId.get(row.aspect_id) : undefined;
    return {
      id: row.id,
      group: row.aspect_id ? groupOf(ctx, row.aspect_id) : 'not_in_catalog',
      aspect: aspect
        ? {
            id: aspect.id,
            title: aspect.title,
            topic: aspect.topic,
            level: aspect.level,
            closed: ctx.states.get(aspect.id)?.kind === 'closed',
          }
        : null,
      phrase: row.phrase,
      quote: row.quote,
      page: row.page,
    };
  });
  items.sort((a, b) => GROUP_ORDER.indexOf(a.group) - GROUP_ORDER.indexOf(b.group) || a.id - b.id);
  return { material, items };
}

/** Findings of a material that still wait for a review decision. */
export function pendingFindings(materialId: string): number {
  return pendingRows(materialId).length;
}

function addAspectSource(aspectId: string, source: string, deferred: boolean): void {
  // A source met again outside the deferral (goal raised) opens the aspect for good.
  getDb()
    .prepare(
      `INSERT INTO grammar_aspect_sources (aspect_id, source, deferred) VALUES (?, ?, ?)
       ON CONFLICT(aspect_id, source) DO UPDATE SET deferred = MIN(deferred, excluded.deferred)`,
    )
    .run(aspectId, source, +deferred);
}

function createTopic(phrase: string, source: string): void {
  const id = `custom.${slug(phrase)}`;
  if (!listAspectsInDependencyOrder().some((a) => a.id === id)) {
    addAspect({
      id,
      title: phrase,
      topic: phrase,
      category: 'Autres',
      level: getGoal()?.level ?? 'A1',
      kind: 'rule',
      prerequisites: [],
    });
  }
  addAspectSource(id, source, false);
}

function sendToWordCards(
  material: { id: string; source: string; book: string | null },
  phrase: string,
  quote: string,
): void {
  const db = getDb();
  const lemma = phrase.toLowerCase();
  const uid = buildUid(lemma, 'phrase');
  const card = findCardByLemmaPos(lemma, 'phrase');
  const existing = !!card;
  if (!existing) {
    upsertCard({
      uid,
      lemma,
      lemma_display: phrase,
      pos: 'phrase',
      sentence: quote,
      book: material.book,
      status: 'pending',
    });
  }
  addSource(uid, material.source, !card || card.book === material.book);
  const { next } = db
    .prepare(
      'SELECT COALESCE(MAX(position), 0) + 1 AS next FROM material_cards WHERE material_id = ?',
    )
    .get(material.id) as { next: number };
  db.prepare(
    'INSERT OR IGNORE INTO material_cards (material_id, card_uid, position, existing) VALUES (?, ?, ?, ?)',
  ).run(material.id, uid, next, +existing);
}

/**
 * Applies the checked findings of a material in one transaction; the rest are skipped, so the
 * material is reviewed once. Above-goal aspects are stored as deferred and stay closed. A known
 * aspect only gains the source. A finding not in the catalog needs an action: a new topic with
 * one aspect, or a word card.
 */
export function applyFindings(
  materialId: string,
  items: readonly { id: number; action?: FindingAction }[],
): GrammarReview {
  const db = getDb();
  db.transaction(() => {
    const material = db
      .prepare('SELECT id, source, book FROM materials WHERE id = ?')
      .get(materialId) as { id: string; source: string; book: string | null } | undefined;
    if (!material) throw new GrammarReviewError('Material not found', 404);
    const pending = new Map(pendingRows(materialId).map((r) => [r.id, r]));
    const ctx = context();
    const checked = new Set<number>();

    for (const item of items) {
      const row = pending.get(item.id);
      if (!row) throw new GrammarReviewError('Finding is not waiting for review', 404);
      if (checked.has(item.id)) continue;
      checked.add(item.id);
      if (row.aspect_id) {
        addAspectSource(
          row.aspect_id,
          material.source,
          groupOf(ctx, row.aspect_id) === 'above_goal',
        );
        continue;
      }
      const phrase = row.phrase ?? '';
      if (item.action === 'topic') {
        if (!slug(phrase)) throw new GrammarReviewError('Phrase cannot name a topic', 422);
        createTopic(phrase, material.source);
      } else if (item.action === 'lexis') {
        sendToWordCards(material, phrase, row.quote);
      } else {
        throw new GrammarReviewError('Choose «Новая тема» or «В лексику» for this finding', 422);
      }
    }

    const decide = db.prepare('UPDATE grammar_findings SET decision = ? WHERE id = ?');
    for (const id of pending.keys()) decide.run(checked.has(id) ? 'applied' : 'skipped', id);
  })();
  return getGrammarReview(materialId);
}
