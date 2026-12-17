import type { Graph } from '@flowforge/engine';

/** One secret URL per workflow. Whoever knows the token can start the workflow. */
export type Webhook = {
  workflowId: string;
  userId: string;
  token: string;
  createdAt: Date;
};

export const hookPath = (workflowId: string, token: string) => `/api/hooks/${workflowId}/${token}`;

export const hasWebhookTrigger = (graph: Graph) => graph.nodes.some((n) => n.type === 'webhook');

/** The body becomes the run's trigger data, so it must be a JSON object (or empty). */
export function asTriggerPayload(body: unknown): Record<string, unknown> | null {
  if (body === undefined || body === null) return {};
  if (typeof body !== 'object' || Array.isArray(body)) return null;
  return body as Record<string, unknown>;
}
