import { getDb } from './db.ts';

export const RECHECK_DELAY_MS = 7 * 24 * 60 * 60 * 1000;

export interface DueRecheck {
  aspect_id: string;
  closed_at: number;
  due_at: number;
}

/** Each passed recheck doubles the wait, so a solid aspect comes back less and less often. */
export function recheckDueAt(
  closedAt: number,
  rechecks: number,
  recheckedAt: number | null,
): number {
  return (recheckedAt ?? closedAt) + RECHECK_DELAY_MS * 2 ** rechecks;
}

export function isRecheckDue(aspectId: string, now = new Date()): boolean {
  return dueRechecks(now).some((r) => r.aspect_id === aspectId);
}

/** Closed aspects whose wait is over, the longest overdue first. */
export function dueRechecks(now = new Date()): DueRecheck[] {
  const rows = getDb()
    .prepare(
      `SELECT aspect_id, closed_at, rechecks, rechecked_at FROM grammar_progress
       WHERE closed_at IS NOT NULL`,
    )
    .all() as {
    aspect_id: string;
    closed_at: number;
    rechecks: number;
    rechecked_at: number | null;
  }[];
  return rows
    .map((r) => ({
      aspect_id: r.aspect_id,
      closed_at: r.closed_at,
      due_at: recheckDueAt(r.closed_at, r.rechecks, r.rechecked_at),
    }))
    .filter((r) => r.due_at <= now.getTime())
    .sort((a, b) => a.due_at - b.due_at);
}
