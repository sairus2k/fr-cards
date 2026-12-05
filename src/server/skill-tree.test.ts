import { cpSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

let tempDir: string;
let prevCwd: string;

beforeAll(() => {
  prevCwd = process.cwd();
  tempDir = realpathSync(mkdtempSync(join(tmpdir(), 'fr-cards-skill-tree-')));
  cpSync(join(prevCwd, 'migrations'), join(tempDir, 'migrations'), { recursive: true });
  process.chdir(tempDir);
});

afterAll(() => {
  process.chdir(prevCwd);
  rmSync(tempDir, { recursive: true, force: true });
});

type Node = { id: string; state: { kind: string }; depth: number; isolated: boolean };

async function get(): Promise<{ nodes: Node[] }> {
  const { createApp } = await import('./app.ts');
  return (await (await createApp().request('/api/skill-tree')).json()) as { nodes: Node[] };
}

describe('skill tree API', () => {
  it('returns every aspect with its state, depth and edge-less flag', async () => {
    const db = await import('../core/db.ts');
    db.migrate();
    const { seedGrammarCatalog, listAspectsInDependencyOrder } = await import('../core/grammar.ts');
    seedGrammarCatalog();
    const progress = await import('../core/grammar-progress.ts');
    progress.setGoal({ level: 'A2', exam: 'DELF A2', targetDate: '2099-06-30' });
    progress.closeAspect('present.base');

    const { nodes } = await get();
    const catalog = listAspectsInDependencyOrder();
    expect(nodes.map((n) => n.id)).toEqual(catalog.map((a) => a.id));

    const by = (id: string) => nodes.find((n) => n.id === id) as Node;
    expect(by('present.base')).toMatchObject({ state: { kind: 'closed' }, depth: 0 });
    expect(by('present.progressif').state).toEqual({ kind: 'available' });
    expect(by('futur.simple').state).toEqual({ kind: 'locked' });
    expect(by('pc.accord-cod').state).toEqual({ kind: 'above_goal' });
    expect(by('futur.simple').depth).toBe(2);

    // Every prerequisite sits strictly left of its dependents.
    for (const a of catalog) {
      for (const p of a.prerequisites) expect(by(p).depth).toBeLessThan(by(a.id).depth);
    }
    const edgeless = nodes.filter((n) => n.isolated);
    expect(edgeless.length).toBeGreaterThan(0);
    for (const n of edgeless) {
      const a = catalog.find((c) => c.id === n.id);
      expect(a?.prerequisites).toEqual([]);
      expect(catalog.some((c) => c.prerequisites.includes(n.id))).toBe(false);
    }
  });
});
