import { conflict, notFound } from '@flowforge/platform/server';
import type { RunRepository } from '../ports';

/**
 * Queued or waiting runs are cancelled at once. A running run is flagged,
 * and its worker stops at the next node boundary (it checks on every heartbeat).
 */
export function makeCancelRun(runs: RunRepository) {
  return async function cancelRun(userId: string, runId: string): Promise<void> {
    if (await runs.cancelIfUnclaimed(userId, runId)) return;
    if (await runs.requestCancel(userId, runId)) return;
    if (!(await runs.findOwned(userId, runId))) throw notFound();
    throw conflict('This run has already finished.');
  };
}
