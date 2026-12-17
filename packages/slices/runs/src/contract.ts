import { z } from 'zod';
import type { Graph, NodeState, RunStatus } from '@flowforge/engine';
import type { RunSource } from './domain/run';

export type { RunSource };

/** HTTP shapes shared by the runs controller and the runs web client. */

export const StartRunSchema = z.object({
  payload: z.record(z.string(), z.unknown(), 'must be a JSON object').default({}),
});

export const DecisionSchema = z.object({ approved: z.boolean('must be true or false') });

export const ListRunsQuerySchema = z.object({ limit: z.coerce.number().int().min(1).max(100).default(20) });

export type RunView = {
  id: string;
  workflowId: string;
  workflowName: string;
  graph: Graph;
  trigger: Record<string, unknown>;
  source: RunSource;
  status: RunStatus;
  nodes: Record<string, NodeState>;
  error?: string;
  createdAt: string;
  startedAt?: string;
  finishedAt?: string;
};

export type RunSummary = Pick<RunView, 'id' | 'status' | 'source' | 'error' | 'createdAt' | 'finishedAt'>;

export type StartRunResponse = { runId: string };
