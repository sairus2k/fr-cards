import { migrate } from '../core/db.ts';
import { type CefrLevel, seedGrammarCatalog } from '../core/grammar.ts';
import {
  type Goal,
  getGoal,
  getGoalSummary,
  type Schedule,
  setGoal,
} from '../core/grammar-progress.ts';

const SCHEDULE_LABEL: Record<Schedule, string> = {
  done: 'Цель достигнута',
  on_track: 'По графику',
  behind: 'Отстаёшь от графика',
};

export function goalSetCommand(opts: { level: string; exam?: string; date: string }): void {
  migrate();
  const goal: Goal = {
    level: opts.level.toUpperCase() as CefrLevel,
    exam: opts.exam ?? `DELF ${opts.level.toUpperCase()}`,
    targetDate: opts.date,
  };
  setGoal(goal);
  console.log(`Goal: ${goal.exam} (${goal.level}) by ${goal.targetDate}`);
}

export function goalShowCommand(): void {
  migrate();
  // The summary counts catalog aspects, and only the server seeds them otherwise.
  seedGrammarCatalog();
  const goal = getGoal();
  if (!goal) {
    console.log('No goal set. Run "fr-cards goal set --level A2 --date YYYY-MM-DD".');
    return;
  }
  const s = getGoalSummary();
  console.log(`${goal.exam} · до ${goal.targetDate}`);
  console.log(
    `Закрыто ${s.closed} из ${s.total}, нужно ${s.neededPerWeek} в неделю. ${SCHEDULE_LABEL[s.schedule]}`,
  );
}
