import type { Graph, NodeState, RunStatus } from '@flowforge/engine';
import type { Run } from '../domain/run';

export type NewRun = Omit<Run, 'id'>;

/** User-facing access. Every method is scoped to one user. */
export interface RunRepository {
  insert(run: NewRun): Promise<string>;
  countActive(userId: string): Promise<number>;
  findOwned(userId: string, id: string): Promise<Run | null>;
  listByWorkflow(userId: string, workflowId: string, limit: number): Promise<Run[]>;
  /** Cancels a run no worker holds (queued or waiting). False if it does not apply. */
  cancelIfUnclaimed(userId: string, id: string): Promise<boolean>;
  /** Flags a running run; its worker stops at the next node boundary. False if it does not apply. */
  requestCancel(userId: string, id: string): Promise<boolean>;
  /** Marks the approval node succeeded and queues the run again. False if someone decided first. */
  approve(userId: string, id: string, nodeId: string, output: unknown): Promise<boolean>;
  /** Marks the approval node and the run failed. False if someone decided first. */
  reject(userId: string, id: string, nodeId: string): Promise<boolean>;
}

/**
 * Worker access. Every write after `claim` is fenced by the lease owner,
 * so a worker that lost its lease can never overwrite another worker's progress.
 */
export interface RunQueue {
  /** Atomically takes the oldest queued run, or a running run whose lease expired. */
  claim(owner: string, leaseMs: number): Promise<Run | null>;
  /** Extends the lease. Null when this worker no longer holds it. */
  heartbeat(id: string, owner: string, leaseMs: number): Promise<{ cancelRequested: boolean } | null>;
  saveNode(id: string, owner: string, nodeId: string, state: NodeState): Promise<boolean>;
  /** Ends this worker's segment. `waiting` keeps the run open; other statuses finish it. */
  finish(id: string, owner: string, result: { status: RunStatus; activeMs: number; error?: string }): Promise<void>;
  /** Hands the run back without finishing it (graceful shutdown). */
  release(id: string, owner: string, activeMs: number): Promise<void>;
}

/** Provided by the workflows slice, wired in by the API app. */
export interface WorkflowReader {
  findOwned(userId: string, workflowId: string): Promise<{ id: string; name: string; graph: Graph } | null>;
}
