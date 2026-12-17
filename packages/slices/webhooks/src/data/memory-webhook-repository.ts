import type { WebhookRepository } from '../app/ports';
import type { Webhook } from '../domain/webhook';

/** In-memory webhooks, for tests and `npm run dev:memory`. Lost on restart. */
export function memoryWebhookRepository(): WebhookRepository {
  const rows = new Map<string, Webhook>();
  return {
    async findByWorkflow(workflowId) {
      return rows.get(workflowId) ?? null;
    },
    async findOrCreate(webhook) {
      if (!rows.has(webhook.workflowId)) rows.set(webhook.workflowId, webhook);
      return rows.get(webhook.workflowId)!;
    },
    async saveToken(webhook) {
      rows.set(webhook.workflowId, { ...(rows.get(webhook.workflowId) ?? webhook), token: webhook.token });
    },
  };
}
