import type { Graph, NodeState, RunStatus } from '@flowforge/engine';

export type RunSource = 'manual' | 'webhook';

export type Run = {
  id: string;
  userId: string;
  workflowId: string;
  workflowName: string;
  /** A snapshot taken when the run started, so later edits to the workflow do not affect it. */
  graph: Graph;
  trigger: Record<string, unknown>;
  source: RunSource;
  status: RunStatus;
  nodes: Record<string, NodeState>;
  error?: string;
  cancelRequested: boolean;
  createdAt: Date;
  /** First time a worker picked the run up. */
  startedAt?: Date;
  finishedAt?: Date;
  /** Execution time used by earlier segments (a segment ends when the run pauses for approval). */
  activeMs: number;
  /** Start of the segment that is executing now; unset while the run waits for a decision. */
  segmentStartedAt?: Date;
};

/** A run that counts toward the user's quota of runs in progress. */
export const ACTIVE_STATUSES: RunStatus[] = ['queued', 'running', 'waiting'];

export const FINISHED_STATUSES: RunStatus[] = ['succeeded', 'failed', 'cancelled'];

export const isFinished = (status: RunStatus) => FINISHED_STATUSES.includes(status);

/** "node: error" for the first failed node, used as the run's error message. */
export function failureSummary(nodes: Record<string, NodeState>): string {
  const failed = Object.entries(nodes).find(([, state]) => state.status === 'failed');
  return failed ? `${failed[0]}: ${failed[1].error}` : 'a node failed';
}
