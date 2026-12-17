/**
 * Public server surface of the workflows slice. Apps import only this file (as @flowforge/workflows/server).
 */
import type { FastifyInstance } from 'fastify';
import type { Db } from 'mongodb';
import type { UserGuard } from '@flowforge/platform/server';
import { workflowsController } from './api/workflows.controller';
import type { WorkflowRepository } from './app/ports';
import { makeWorkflowUseCases } from './app/use-cases';
import { mongoWorkflowRepository } from './data/mongo-workflow-repository';

export function buildWorkflowsSlice(workflows: WorkflowRepository) {
  const useCases = makeWorkflowUseCases(workflows);
  return {
    routes: (guard: UserGuard) => async (app: FastifyInstance) => workflowsController(app, { useCases, guard }),
    /** Read access for other slices: (userId, workflowId) -> { id, name, graph } | null. */
    findOwned: useCases.findOwned,
  };
}

export function createWorkflowsSlice(db: Db) {
  const workflows = mongoWorkflowRepository(db);
  return { ...buildWorkflowsSlice(workflows), ensureIndexes: workflows.ensureIndexes };
}

export type { WorkflowChanges, WorkflowRepository } from './app/ports';
export type { Workflow } from './domain/workflow';

/** In-memory adapters: tests and `npm run dev:memory` (no MongoDB, data lost on restart). */
export { memoryWorkflowRepository } from './data/memory-workflow-repository';
