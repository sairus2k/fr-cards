import { type CefrLevel, listAspectsInDependencyOrder } from './grammar.ts';
import { type AspectState, aspectStates, getGoal, loadProgress } from './grammar-progress.ts';

export interface SkillNode {
  id: string;
  title: string;
  category: string;
  level: CefrLevel;
  state: AspectState;
  prerequisites: string[];
  /** Length of the longest prerequisite chain below the aspect; 0 for a foundation. */
  depth: number;
  /** No prerequisites and nothing depends on it, so the tree draws no edge for it. */
  isolated: boolean;
}

export interface SkillTree {
  /** In dependency order, so a prerequisite always precedes its dependents. */
  nodes: SkillNode[];
}

export function getSkillTree(): SkillTree {
  const catalog = listAspectsInDependencyOrder();
  const states = aspectStates(catalog, loadProgress(), getGoal()?.level ?? 'B1');
  const depth = new Map<string, number>();
  const required = new Set(catalog.flatMap((a) => a.prerequisites));
  const nodes = catalog.map((a) => {
    const d = a.prerequisites.length
      ? 1 + Math.max(...a.prerequisites.map((p) => depth.get(p) ?? 0))
      : 0;
    depth.set(a.id, d);
    return {
      id: a.id,
      title: a.title,
      category: a.category,
      level: a.level,
      state: states.get(a.id) as AspectState,
      prerequisites: [...a.prerequisites],
      depth: d,
      isolated: a.prerequisites.length === 0 && !required.has(a.id),
    };
  });
  return { nodes };
}
