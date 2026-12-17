import type { Graph } from '@flowforge/engine';
import type { Webhook } from '../domain/webhook';

export interface WebhookRepository {
  findByWorkflow(workflowId: string): Promise<Webhook | null>;
  /** Returns the existing webhook, or stores `webhook` if the workflow has none yet. */
  findOrCreate(webhook: Webhook): Promise<Webhook>;
  /** Stores `webhook`, replacing the token of an existing one. */
  saveToken(webhook: Webhook): Promise<void>;
}

/** Provided by the workflows slice, wired in by the API app. */
export interface WorkflowReader {
  findOwned(userId: string, workflowId: string): Promise<{ id: string; graph: Graph } | null>;
}

/** Provided by the runs slice, wired in by the API app. */
export type RunStarter = (cmd: {
  userId: string;
  workflowId: string;
  trigger: Record<string, unknown>;
  source: 'webhook';
}) => Promise<string>;
