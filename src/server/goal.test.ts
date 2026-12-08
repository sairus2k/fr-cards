import { cpSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

let tempDir: string;
let prevCwd: string;

beforeAll(() => {
  prevCwd = process.cwd();
  tempDir = realpathSync(mkdtempSync(join(tmpdir(), 'fr-cards-goal-')));
  cpSync(join(prevCwd, 'migrations'), join(tempDir, 'migrations'), { recursive: true });
  process.chdir(tempDir);
});

afterAll(() => {
  process.chdir(prevCwd);
  rmSync(tempDir, { recursive: true, force: true });
});

async function setup() {
  const db = await import('../core/db.ts');
  db.migrate();
  const { createApp } = await import('./app.ts');
  const app = createApp();
  const put = async (body: unknown) => {
    const res = await app.request('/api/goal', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    // biome-ignore lint/suspicious/noExplicitAny: tests assert on the shape of whatever the API returned
    return { status: res.status, body: (await res.json()) as any };
  };
  const { getGoal } = await import('../core/grammar-progress.ts');
  return { put, getGoal };
}

describe('goal API', () => {
  it('stores a goal, defaults the exam label to the level, and changes it', async () => {
    const { put, getGoal } = await setup();

    const set = await put({ level: 'A2', target_date: '2027-06-30', exam: '  ' });
    expect(set).toEqual({
      status: 200,
      body: { level: 'A2', exam: 'DELF A2', target_date: '2027-06-30' },
    });
    expect(getGoal()).toEqual({ level: 'A2', exam: 'DELF A2', targetDate: '2027-06-30' });

    const changed = await put({ level: 'B1', target_date: '2028-01-15', exam: 'TCF' });
    expect(changed.body).toEqual({ level: 'B1', exam: 'TCF', target_date: '2028-01-15' });
    expect(getGoal()).toEqual({ level: 'B1', exam: 'TCF', targetDate: '2028-01-15' });
  });

  it('rejects an unknown level and a date that does not exist', async () => {
    const { put, getGoal } = await setup();
    await put({ level: 'A1', target_date: '2027-03-01' });

    expect((await put({ level: 'C2', target_date: '2027-06-30' })).status).toBe(422);
    expect((await put({ level: 'A2', target_date: '30.06.2027' })).status).toBe(422);
    const impossible = await put({ level: 'A2', target_date: '2027-02-30' });
    expect(impossible).toEqual({
      status: 422,
      body: { error: 'Target date must be a real date as YYYY-MM-DD, got "2027-02-30"' },
    });
    expect(getGoal()).toEqual({ level: 'A1', exam: 'DELF A1', targetDate: '2027-03-01' });
  });
});
