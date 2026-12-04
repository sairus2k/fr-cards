import { beforeEach, describe, expect, it, vi } from 'vitest';

const calls: string[] = [];
const push = vi.fn(async () => {
  calls.push('push');
});

vi.mock('../cli/enrich.ts', () => ({
  enrichCommand: async ({ uid }: { uid: string }) => {
    calls.push(`enrich ${uid}`);
  },
}));
vi.mock('../cli/push.ts', () => ({ pushCommand: push }));

beforeEach(() => {
  calls.length = 0;
  push.mockClear();
});

describe('enrichAndPush', () => {
  it('enriches every accepted card, then pushes once', async () => {
    const { enrichAndPush } = await import('./finalize.ts');
    await enrichAndPush(['a', 'b']);
    expect(calls).toEqual(['enrich a', 'enrich b', 'push']);
  });

  it('keeps going after Anki is unreachable, so the next run can retry', async () => {
    const { enrichAndPush } = await import('./finalize.ts');
    push.mockRejectedValueOnce(new Error('connection refused'));
    await expect(enrichAndPush(['a'])).resolves.toBeUndefined();
    await enrichAndPush(['b']);
    expect(calls).toEqual(['enrich a', 'enrich b', 'push']);
  });
});
