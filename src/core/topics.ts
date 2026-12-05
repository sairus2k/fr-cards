import { currentBook } from './books.ts';
import { SESSION_SIZE } from './exercises.ts';
import { type CefrLevel, listAspectsInDependencyOrder } from './grammar.ts';
import {
  type AspectState,
  aspectStates,
  type GoalSummary,
  getGoal,
  goalSummary,
  loadProgress,
  TOPIC_STATUS_LABEL,
  type TopicStatus,
  topicStatus,
} from './grammar-progress.ts';
import { dueRechecks } from './grammar-recheck.ts';
import { openedAspectSources } from './grammar-review.ts';
import { parseSource } from './materials.ts';

export interface TopicAspect {
  id: string;
  title: string;
  level: CefrLevel;
  state: AspectState;
}

export interface TopicView {
  title: string;
  status: TopicStatus;
  status_label: string;
  aspects: TopicAspect[];
  /** Aspects at or below the goal level, closed and all. */
  closed: number;
  total: number;
  /** Lowest and highest level among the in-scope aspects, e.g. "A1–A2". */
  levels: string;
  /** "Book · Unité 3, Unité 4": the units up to the cursor that plan this topic. */
  sources: string | null;
  /** Set for a topic planned only in units after the cursor. */
  opens_in: string | null;
}

export interface TopicsOverview {
  book: { title: string; unit_label: string } | null;
  goal: (GoalSummary & { exam: string; level: CefrLevel; target_date: string }) | null;
  /** The most overdue closed aspect; null when no recheck is due. */
  recheck: { aspect_id: string; topic: string; closed_at: number; tasks: number } | null;
  topics: TopicView[];
}

const LEVELS: readonly CefrLevel[] = ['A1', 'A2', 'B1'];

/**
 * Topics worth showing: those already studied or planned in a unit up to the cursor, and those
 * planned only for later units. Without a book only studied topics appear, since the catalog
 * alone says nothing about what is next.
 */
export function getTopicsOverview(now = new Date()): TopicsOverview {
  const catalog = listAspectsInDependencyOrder();
  const progress = loadProgress();
  const goal = getGoal();
  const states = aspectStates(catalog, progress, goal?.level ?? 'B1');
  const book = currentBook();
  const opened = openedAspectSources(states);

  const topicOf = new Map(catalog.map((a) => [a.id, a.topic]));
  const reached = new Map<string, string[]>();
  const upcoming = new Map<string, string>();
  for (const unit of book?.units ?? []) {
    for (const { id } of unit.aspects) {
      const topic = topicOf.get(id);
      if (!topic) continue;
      if (unit.n <= book!.current_unit) {
        const labels = reached.get(topic) ?? [];
        reached.set(topic, labels.includes(unit.label) ? labels : [...labels, unit.label]);
      } else if (!upcoming.has(topic)) {
        upcoming.set(topic, unit.label);
      }
    }
  }

  // A material that opened a topic adds its unit to the topic's sources.
  for (const [id, sources] of opened) {
    const topic = topicOf.get(id);
    if (!topic) continue;
    for (const source of sources) {
      const { book: sourceBook, book_unit } = parseSource(source);
      const labels = reached.get(topic) ?? [];
      if (book && sourceBook === book.title && book_unit && !labels.includes(book_unit)) {
        reached.set(topic, [...labels, book_unit]);
      }
    }
  }

  const byTopic = new Map<string, typeof catalog>();
  for (const a of catalog) byTopic.set(a.topic, [...(byTopic.get(a.topic) ?? []), a]);

  const topics: TopicView[] = [];
  for (const [title, aspects] of byTopic) {
    const studied = aspects.some((a) => progress.has(a.id) || opened.has(a.id));
    const labels = reached.get(title);
    const opensIn = !studied && !labels ? (upcoming.get(title) ?? null) : null;
    if (!studied && !labels && !opensIn) continue;

    const aspectStatesOf = aspects.map((a) => states.get(a.id) as AspectState);
    const inScope = aspects.filter((_, i) => aspectStatesOf[i]?.kind !== 'above_goal');
    const status = opensIn ? 'later' : topicStatus(aspectStatesOf);
    const scopeLevels = inScope.map((a) => LEVELS.indexOf(a.level));
    const lo = LEVELS[Math.min(...scopeLevels)];
    const hi = LEVELS[Math.max(...scopeLevels)];
    topics.push({
      title,
      status,
      status_label: TOPIC_STATUS_LABEL[status],
      aspects: aspects.map((a, i) => ({
        id: a.id,
        title: a.title,
        level: a.level,
        state: aspectStatesOf[i] as AspectState,
      })),
      closed: inScope.filter((a) => progress.get(a.id)?.closedAt != null).length,
      total: inScope.length,
      levels: !lo ? '' : lo === hi ? lo : `${lo}–${hi}`,
      sources: book && labels ? `${book.title} · ${labels.join(', ')}` : null,
      opens_in: opensIn,
    });
  }

  return {
    book: book
      ? { title: book.title, unit_label: book.units[book.current_unit - 1]?.label ?? '' }
      : null,
    goal: goal
      ? {
          ...goalSummary(catalog, progress, goal, now),
          exam: goal.exam,
          level: goal.level,
          target_date: goal.targetDate,
        }
      : null,
    recheck: recheckBanner(catalog, now),
    topics,
  };
}

function recheckBanner(catalog: ReturnType<typeof listAspectsInDependencyOrder>, now: Date) {
  const due = dueRechecks(now)[0];
  const aspect = due && catalog.find((a) => a.id === due.aspect_id);
  if (!due || !aspect) return null;
  return {
    aspect_id: due.aspect_id,
    topic: aspect.topic,
    closed_at: due.closed_at,
    tasks: SESSION_SIZE,
  };
}
