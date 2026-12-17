import { notFound } from '@flowforge/platform/server';
import type { RunSummary, RunView } from '../../contract';
import { isFinished } from '../../domain/run';
import type { RunRepository } from '../ports';
import { toRunSummary, toRunView } from './views';

export function makeReadRuns(runs: RunRepository) {
  return {
    async get(userId: string, runId: string): Promise<RunView> {
      const run = await runs.findOwned(userId, runId);
      if (!run) throw notFound();
      return toRunView(run);
    },

    async list(userId: string, workflowId: string, limit: number): Promise<RunSummary[]> {
      return (await runs.listByWorkflow(userId, workflowId, limit)).map(toRunSummary);
    },

    /** One frame of the live view: the run as it is now, and whether it can still change. */
    async snapshot(userId: string, runId: string): Promise<{ data: RunView; done: boolean } | null> {
      const run = await runs.findOwned(userId, runId);
      return run && { data: toRunView(run), done: isFinished(run.status) };
    },
  };
}

export type ReadRuns = ReturnType<typeof makeReadRuns>;
