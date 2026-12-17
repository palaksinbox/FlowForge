import { conflict, notFound } from '@flowforge/platform/server';
import { checkDecision } from '../../domain/decision';
import type { RunRepository } from '../ports';

/** Approve: the run is queued again and continues after the approval node. Reject: the run fails. */
export function makeDecide(runs: RunRepository) {
  return async function decide(userId: string, runId: string, nodeId: string, approved: boolean): Promise<void> {
    const run = await runs.findOwned(userId, runId);
    if (!run) throw notFound();

    const check = checkDecision(run, nodeId);
    if (!check.ok && check.reason === 'unknown_node') throw notFound();
    if (!check.ok) throw conflict('This step is not waiting for a decision.');

    const output = { approved: true, message: check.message, decidedAt: new Date().toISOString() };
    const applied = approved ? await runs.approve(userId, runId, nodeId, output) : await runs.reject(userId, runId, nodeId);
    if (!applied) throw conflict('This step was already decided.');
  };
}
