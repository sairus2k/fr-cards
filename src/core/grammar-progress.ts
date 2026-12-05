import { getDb } from './db.ts';
import { type CefrLevel, type GrammarAspect, listAspectsInDependencyOrder } from './grammar.ts';

export const ASPECT_LEVELS = 3;

const CEFR_ORDER: readonly CefrLevel[] = ['A1', 'A2', 'B1'];

export interface Goal {
  level: CefrLevel;
  exam: string;
  /** ISO date, YYYY-MM-DD. */
  targetDate: string;
}

export type AspectState =
  | { kind: 'locked' }
  | { kind: 'available' }
  | { kind: 'in_progress'; level: number }
  | { kind: 'closed' }
  | { kind: 'above_goal' };

export interface AspectProgress {
  level: number;
  /** Epoch ms; set once the aspect is closed. */
  closedAt: number | null;
}

export type TopicStatus = 'open' | 'in_progress' | 'closed' | 'later';

/** Labels shown on the topics screen. */
export const TOPIC_STATUS_LABEL: Record<TopicStatus, string> = {
  open: 'Открыта',
  in_progress: 'В работе',
  closed: 'Закрыта',
  later: 'Позже',
};

const isAboveGoal = (a: GrammarAspect, goal: CefrLevel) =>
  CEFR_ORDER.indexOf(a.level) > CEFR_ORDER.indexOf(goal);

/**
 * State of every aspect. An aspect above the goal level stays out of reach (unless it was
 * closed already), so raising the goal is the only thing that releases it. An available aspect
 * has all its prerequisites closed, whatever their level.
 */
export function aspectStates(
  aspects: readonly GrammarAspect[],
  progress: ReadonlyMap<string, AspectProgress>,
  goal: CefrLevel,
): Map<string, AspectState> {
  const states = new Map<string, AspectState>();
  const closed = (id: string) => progress.get(id)?.closedAt != null;
  for (const a of aspects) {
    const p = progress.get(a.id);
    let state: AspectState;
    if (p?.closedAt != null) state = { kind: 'closed' };
    else if (isAboveGoal(a, goal)) state = { kind: 'above_goal' };
    else if (p) state = { kind: 'in_progress', level: p.level };
    else if (a.prerequisites.every(closed)) state = { kind: 'available' };
    else state = { kind: 'locked' };
    states.set(a.id, state);
  }
  return states;
}

/**
 * Derived from the topic's aspects at or below the goal level: closed when all of them are,
 * in progress when one has been started, open when one can be started or is already closed,
 * and later when nothing is within reach yet.
 */
export function topicStatus(states: readonly AspectState[]): TopicStatus {
  const inScope = states.filter((s) => s.kind !== 'above_goal');
  if (inScope.length > 0 && inScope.every((s) => s.kind === 'closed')) return 'closed';
  if (inScope.some((s) => s.kind === 'in_progress')) return 'in_progress';
  if (inScope.some((s) => s.kind === 'available' || s.kind === 'closed')) return 'open';
  return 'later';
}

export type Schedule = 'done' | 'on_track' | 'behind';

export interface GoalSummary {
  closed: number;
  total: number;
  /** Aspects per week that must be closed to finish by the target date; 0 when done. */
  neededPerWeek: number;
  schedule: Schedule;
}

const DAY = 86_400_000;
const PACE_WINDOW_DAYS = 28;

/**
 * Counts aspects at or below the goal level. Schedule rule: done when none remain; behind once
 * the target date has passed; otherwise on track when the aspects closed over the last 28 days,
 * per week, reach the weekly pace still needed. Judging by recent pace needs no stored start
 * point, so it stays meaningful when the goal is raised.
 */
export function goalSummary(
  aspects: readonly GrammarAspect[],
  progress: ReadonlyMap<string, AspectProgress>,
  goal: Goal,
  now: Date,
): GoalSummary {
  const inScope = aspects.filter((a) => !isAboveGoal(a, goal.level));
  const closedAspects = inScope.filter((a) => progress.get(a.id)?.closedAt != null);
  const total = inScope.length;
  const closed = closedAspects.length;
  const remaining = total - closed;
  if (remaining === 0) return { closed, total, neededPerWeek: 0, schedule: 'done' };

  const daysLeft = (Date.parse(`${goal.targetDate}T23:59:59Z`) - now.getTime()) / DAY;
  if (daysLeft <= 0) return { closed, total, neededPerWeek: remaining, schedule: 'behind' };
  const neededPerWeek = Math.ceil(remaining / Math.max(daysLeft / 7, 1));

  const since = now.getTime() - PACE_WINDOW_DAYS * DAY;
  const recent = closedAspects.filter((a) => (progress.get(a.id)?.closedAt ?? 0) >= since).length;
  const perWeek = recent / (PACE_WINDOW_DAYS / 7);
  return {
    closed,
    total,
    neededPerWeek,
    schedule: perWeek >= neededPerWeek ? 'on_track' : 'behind',
  };
}

export function setGoal(goal: Goal): void {
  if (!CEFR_ORDER.includes(goal.level)) throw new Error(`Unknown CEFR level "${goal.level}"`);
  const valid =
    /^\d{4}-\d{2}-\d{2}$/.test(goal.targetDate) &&
    new Date(`${goal.targetDate}T00:00:00Z`).toISOString().startsWith(goal.targetDate);
  if (!valid)
    throw new Error(`Target date must be a real date as YYYY-MM-DD, got "${goal.targetDate}"`);
  getDb()
    .prepare(
      `INSERT INTO grammar_goal (id, level, exam, target_date) VALUES (1, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         level = excluded.level, exam = excluded.exam, target_date = excluded.target_date`,
    )
    .run(goal.level, goal.exam, goal.targetDate);
}

export function getGoal(): Goal | null {
  const row = getDb()
    .prepare('SELECT level, exam, target_date AS targetDate FROM grammar_goal WHERE id = 1')
    .get() as Goal | undefined;
  return row ?? null;
}

export function loadProgress(): Map<string, AspectProgress> {
  const rows = getDb()
    .prepare('SELECT aspect_id, level, closed_at FROM grammar_progress')
    .all() as { aspect_id: string; level: number; closed_at: number | null }[];
  return new Map(rows.map((r) => [r.aspect_id, { level: r.level, closedAt: r.closed_at }]));
}

function requireGoal(): Goal {
  const goal = getGoal();
  if (!goal) throw new Error('No goal set: run "fr-cards goal set" first');
  return goal;
}

export function getAspectStates(): Map<string, AspectState> {
  return aspectStates(listAspectsInDependencyOrder(), loadProgress(), requireGoal().level);
}

export function getGoalSummary(now = new Date()): GoalSummary {
  return goalSummary(listAspectsInDependencyOrder(), loadProgress(), requireGoal(), now);
}

export function requireStartable(aspectId: string): AspectState {
  const state = getAspectStates().get(aspectId);
  if (!state) throw new Error(`Unknown aspect "${aspectId}"`);
  if (state.kind !== 'available' && state.kind !== 'in_progress') {
    throw new Error(`Aspect "${aspectId}" is not available (${state.kind})`);
  }
  return state;
}

/** Records that an aspect is being studied at the given level (1..3). */
export function setAspectLevel(aspectId: string, level: number): void {
  if (!Number.isInteger(level) || level < 1 || level > ASPECT_LEVELS) {
    throw new Error(`Aspect level must be 1..${ASPECT_LEVELS}, got ${level}`);
  }
  requireStartable(aspectId);
  getDb()
    .prepare(
      `INSERT INTO grammar_progress (aspect_id, level) VALUES (?, ?)
       ON CONFLICT(aspect_id) DO UPDATE SET level = excluded.level`,
    )
    .run(aspectId, level);
}

export function closeAspect(aspectId: string, now = new Date()): void {
  requireStartable(aspectId);
  getDb()
    .prepare(
      `INSERT INTO grammar_progress (aspect_id, level, closed_at) VALUES (?, ?, ?)
       ON CONFLICT(aspect_id) DO UPDATE SET level = excluded.level, closed_at = excluded.closed_at,
         rechecks = 0, rechecked_at = NULL`,
    )
    .run(aspectId, ASPECT_LEVELS, now.getTime());
}
