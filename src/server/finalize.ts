import { enrichCommand } from '../cli/enrich.ts';
import { pushCommand } from '../cli/push.ts';
import { listByStatus } from '../core/db.ts';
import { log } from '../lib/log.ts';

// One run at a time: two pushes in parallel would race on the same notes.
let chain: Promise<void> = Promise.resolve();

/**
 * Enriches the accepted cards (this is where the image is paid for) and pushes them. If Anki
 * is unreachable the cards stay `enriched` in the database and `retryPending` sends them later.
 */
export function enrichAndPush(uids: string[]): Promise<void> {
  chain = chain.then(async () => {
    try {
      for (const uid of uids) await enrichCommand({ uid });
      await pushCommand({});
    } catch (err) {
      log.warn({ err: (err as Error).message }, 'enrich and push failed, cards wait for retry');
    }
  });
  return chain;
}

export function retryPending(): Promise<void> {
  const uids = [...listByStatus('reviewed'), ...listByStatus('enriched')].map((c) => c.uid);
  return uids.length > 0 ? enrichAndPush(uids) : Promise.resolve();
}
