/**
 * Public server surface of the runs slice (API side). Apps import only this file (as @flowforge/runs/server).
 */
import type { FastifyInstance } from 'fastify';
import type { Db } from 'mongodb';
import type { UserGuard } from '@flowforge/platform/server';
import { runsController } from './api/runs.controller';
import type { RunRepository, WorkflowReader } from './app/ports';
import { makeCancelRun, makeDecide, makeReadRuns, makeStartRun } from './app/user';
import { mongoRunStore } from './data/mongo-run-store';

export type RunsSliceOptions = { maxActiveRuns: number; streamIntervalMs?: number };

export function buildRunsSlice(ports: { runs: RunRepository; workflows: WorkflowReader }, opts: RunsSliceOptions) {
  const startRun = makeStartRun({ ...ports, maxActiveRuns: opts.maxActiveRuns });
  const useCases = {
    startRun,
    readRuns: makeReadRuns(ports.runs),
    cancelRun: makeCancelRun(ports.runs),
    decide: makeDecide(ports.runs),
  };
  return {
    routes: (guard: UserGuard) => async (app: FastifyInstance) =>
      runsController(app, { ...useCases, guard, streamIntervalMs: opts.streamIntervalMs ?? 500 }),
    /** For the webhooks slice: queue a run for (userId, workflowId). */
    startRun,
  };
}

export function createRunsSlice(db: Db, workflows: WorkflowReader, opts: RunsSliceOptions) {
  const runs = mongoRunStore(db);
  return { ...buildRunsSlice({ runs, workflows }, opts), ensureIndexes: runs.ensureIndexes };
}

export type { NewRun, RunQueue, RunRepository, WorkflowReader } from './app/ports';
export type { StartRunCommand } from './app/user';
export type { Run } from './domain/run';

/** In-memory adapters: tests and `npm run dev:memory` (no MongoDB, data lost on restart). */
export { memoryRunStore } from './data/memory-run-store';
