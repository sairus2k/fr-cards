import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { GrammarAspect } from './grammar.ts';
import type { AspectProgress, AspectState } from './grammar-progress.ts';

let tempDir: string;
let prevCwd: string;

beforeAll(() => {
  prevCwd = process.cwd();
  tempDir = mkdtempSync(join(tmpdir(), 'fr-cards-progress-test-'));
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
  const catalog = await import('./grammar-catalog.ts');
  const grammar = await import('./grammar.ts');
  const progress = await import('./grammar-progress.ts');
  grammar.seedGrammarCatalog();
  db.getDb().prepare('DELETE FROM grammar_progress').run();
  db.getDb().prepare('DELETE FROM grammar_goal').run();
  return { ...db, ...grammar, ...progress, GRAMMAR_CATALOG: catalog.GRAMMAR_CATALOG };
}

const NOW = new Date('2026-12-01T12:00:00Z');
const DAY = 86_400_000;
const none = new Map<string, AspectProgress>();
const kind = (states: Map<string, AspectState>, id: string) => states.get(id)?.kind;

describe('aspectStates on the real catalog', () => {
  it('makes an aspect available only when all its prerequisites are closed', async () => {
    const { aspectStates, GRAMMAR_CATALOG } = await setup();
    const closedAt = (ids: string[]) =>
      new Map(ids.map((id) => [id, { level: 3, closedAt: 1 } as AspectProgress]));

    // pc.complet needs pc.base; futur.simple needs futur.proche
    expect(kind(aspectStates(GRAMMAR_CATALOG, none, 'B1'), 'present.base')).toBe('available');
    expect(kind(aspectStates(GRAMMAR_CATALOG, none, 'B1'), 'pc.complet')).toBe('locked');
    expect(kind(aspectStates(GRAMMAR_CATALOG, closedAt(['present.base']), 'B1'), 'pc.base')).toBe(
      'available',
    );
    expect(kind(aspectStates(GRAMMAR_CATALOG, closedAt(['pc.base']), 'B1'), 'pc.complet')).toBe(
      'available',
    );

    // passe.alternance has two prerequisites: one closed is not enough
    const alternance = GRAMMAR_CATALOG.find((a) => a.id === 'passe.alternance') as GrammarAspect;
    expect(alternance.prerequisites.length).toBeGreaterThan(1);
    const [first = '', ...rest] = alternance.prerequisites;
    expect(kind(aspectStates(GRAMMAR_CATALOG, closedAt([first]), 'B1'), alternance.id)).toBe(
      'locked',
    );
    expect(
      kind(aspectStates(GRAMMAR_CATALOG, closedAt([first, ...rest]), 'B1'), alternance.id),
    ).toBe('available');
  });

  it('reports a started aspect as in progress at its level', async () => {
    const { aspectStates, GRAMMAR_CATALOG } = await setup();
    const progress = new Map([['present.base', { level: 2, closedAt: null }]]);
    expect(aspectStates(GRAMMAR_CATALOG, progress, 'A2').get('present.base')).toEqual({
      kind: 'in_progress',
      level: 2,
    });
  });

  it('keeps aspects above the goal out of reach until the goal is raised', async () => {
    const { aspectStates, GRAMMAR_CATALOG } = await setup();
    // every prerequisite of a B1 aspect with no B1 prerequisites closed: still above goal A2
    const everyBelowB1 = new Map(
      GRAMMAR_CATALOG.filter((a) => a.level !== 'B1').map((a) => [
        a.id,
        { level: 3, closedAt: 1 } as AspectProgress,
      ]),
    );
    const b1 = GRAMMAR_CATALOG.filter((a) => a.level === 'B1');
    const a2 = aspectStates(GRAMMAR_CATALOG, everyBelowB1, 'A2');
    for (const a of b1) expect(kind(a2, a.id)).toBe('above_goal');
    expect(kind(aspectStates(GRAMMAR_CATALOG, none, 'A1'), 'futur.simple')).toBe('above_goal');

    const raised = aspectStates(GRAMMAR_CATALOG, everyBelowB1, 'B1');
    const released = b1.filter((a) => kind(raised, a.id) === 'available');
    expect(released.length).toBeGreaterThan(0);
    expect(b1.some((a) => kind(raised, a.id) === 'above_goal')).toBe(false);
  });
});

describe('topicStatus', () => {
  it('is derived from the aspect states', async () => {
    const { topicStatus } = await setup();
    const closed: AspectState = { kind: 'closed' };
    const available: AspectState = { kind: 'available' };
    const locked: AspectState = { kind: 'locked' };
    const above: AspectState = { kind: 'above_goal' };
    expect(topicStatus([closed, closed])).toBe('closed');
    expect(topicStatus([closed, above])).toBe('closed');
    expect(topicStatus([closed, available])).toBe('open');
    expect(topicStatus([available, locked])).toBe('open');
    expect(topicStatus([closed, { kind: 'in_progress', level: 1 }, locked])).toBe('in_progress');
    expect(topicStatus([locked, above])).toBe('later');
    expect(topicStatus([above])).toBe('later');
  });
});

describe('goalSummary', () => {
  const aspects = (levels: GrammarAspect['level'][]): GrammarAspect[] =>
    levels.map((level, i) => ({
      id: `a${i}`,
      title: `a${i}`,
      topic: 'T',
      category: 'C',
      level,
      kind: 'rule',
      prerequisites: [],
    }));
  const goal = { level: 'A2' as const, exam: 'DELF A2', targetDate: '2027-01-26' }; // 56 days left
  const closedDaysAgo = (...days: number[]) =>
    new Map(days.map((d, i) => [`a${i}`, { level: 3, closedAt: NOW.getTime() - d * DAY }]));

  it('counts closed against total at or below the goal level and the weekly pace needed', async () => {
    const { goalSummary } = await setup();
    const list = aspects(['A1', 'A1', 'A2', 'A2', 'A2', 'A2', 'A2', 'A2', 'A2', 'B1']);
    const summary = goalSummary(list, closedDaysAgo(1, 2), goal, NOW);
    expect(summary).toMatchObject({ closed: 2, total: 9, neededPerWeek: 1 }); // 7 left over 8 weeks
    expect(goalSummary(list, none, { ...goal, level: 'B1' }, NOW).total).toBe(10);
  });

  it('is on track when the last 28 days reached the needed pace, otherwise behind', async () => {
    const { goalSummary } = await setup();
    const list = aspects(Array(20).fill('A1'));
    // 8 left over 8 weeks: 1 per week needed, 12 closed in the last 4 weeks is 3 per week
    const fast = goalSummary(list, closedDaysAgo(...Array(12).fill(3)), goal, NOW);
    expect(fast).toMatchObject({ neededPerWeek: 1, schedule: 'on_track' });
    const tight = { ...goal, targetDate: '2026-12-15' }; // 14.5 days left
    // 14.5 days left: 4 left needs 2 per week and 16 closed is 4 per week; 12 left needs 6
    expect(goalSummary(list, closedDaysAgo(...Array(16).fill(3)), tight, NOW)).toMatchObject({
      neededPerWeek: 2,
      schedule: 'on_track',
    });
    expect(goalSummary(list, closedDaysAgo(...Array(8).fill(3)), tight, NOW)).toMatchObject({
      neededPerWeek: 6,
      schedule: 'behind',
    });
    // closures older than 28 days do not count as pace
    expect(goalSummary(list, closedDaysAgo(...Array(16).fill(40)), tight, NOW).schedule).toBe(
      'behind',
    );
  });

  it('is done when nothing remains and behind once the date has passed', async () => {
    const { goalSummary } = await setup();
    const list = aspects(['A1', 'A1']);
    expect(goalSummary(list, closedDaysAgo(1, 2), goal, NOW)).toMatchObject({
      neededPerWeek: 0,
      schedule: 'done',
    });
    const late = { ...goal, targetDate: '2026-11-30' };
    expect(goalSummary(list, closedDaysAgo(1), late, NOW)).toMatchObject({
      neededPerWeek: 1,
      schedule: 'behind',
    });
  });
});

describe('goal and progress in the database', () => {
  beforeEach(async () => {
    await setup();
  });

  it('stores the goal, replaces it and rejects bad input', async () => {
    const { getGoal, setGoal } = await setup();
    expect(getGoal()).toBeNull();
    setGoal({ level: 'A2', exam: 'DELF A2', targetDate: '2027-06-30' });
    expect(getGoal()).toEqual({ level: 'A2', exam: 'DELF A2', targetDate: '2027-06-30' });
    setGoal({ level: 'B1', exam: 'DELF B1', targetDate: '2028-01-31' });
    expect(getGoal()?.level).toBe('B1');
    expect(() => setGoal({ level: 'C1' as 'B1', exam: 'x', targetDate: '2028-01-31' })).toThrow(
      'Unknown CEFR level',
    );
    expect(() => setGoal({ level: 'A2', exam: 'x', targetDate: '2028-02-31' })).toThrow(
      'real date',
    );
  });

  it('requires a goal, enforces availability and releases aspects when the goal is raised', async () => {
    const { closeAspect, getAspectStates, getGoalSummary, setAspectLevel, setGoal } = await setup();
    expect(() => getAspectStates()).toThrow('No goal set');

    setGoal({ level: 'A1', exam: 'DELF A1', targetDate: '2027-06-30' });
    expect(kind(getAspectStates(), 'futur.simple')).toBe('above_goal');
    expect(() => setAspectLevel('pc.base', 1)).toThrow('not available (locked)');
    expect(() => closeAspect('futur.simple')).toThrow('not available (above_goal)');
    expect(() => setAspectLevel('present.base', 4)).toThrow('1..3');

    setAspectLevel('present.base', 2);
    expect(getAspectStates().get('present.base')).toEqual({ kind: 'in_progress', level: 2 });
    closeAspect('present.base');
    expect(kind(getAspectStates(), 'futur.proche')).toBe('available');
    closeAspect('futur.proche');
    expect(kind(getAspectStates(), 'futur.simple')).toBe('above_goal');
    expect(getGoalSummary().closed).toBe(2);

    setGoal({ level: 'A2', exam: 'DELF A2', targetDate: '2027-06-30' });
    expect(kind(getAspectStates(), 'futur.simple')).toBe('available');
  });
});
