import { conflict, invalid, notFound } from '@flowforge/platform/server';
import type { WebhookInfo } from '../contract';
import { asTriggerPayload, hasWebhookTrigger, hookPath } from '../domain/webhook';
import type { RunStarter, WebhookRepository, WorkflowReader } from './ports';
import { newToken, tokensMatch } from './tokens';

export type WebhookDeps = { webhooks: WebhookRepository; workflows: WorkflowReader; startRun: RunStarter };

export function makeWebhookUseCases({ webhooks, workflows, startRun }: WebhookDeps) {
  async function assertOwned(userId: string, workflowId: string) {
    if (!(await workflows.findOwned(userId, workflowId))) throw notFound();
  }

  return {
    /** The owner's webhook URL; created on first request. */
    async get(userId: string, workflowId: string): Promise<WebhookInfo> {
      await assertOwned(userId, workflowId);
      const hook = await webhooks.findOrCreate({ workflowId, userId, token: newToken(), createdAt: new Date() });
      return { path: hookPath(workflowId, hook.token) };
    },

    /** Issues a new token; the old URL stops working immediately. */
    async rotate(userId: string, workflowId: string): Promise<WebhookInfo> {
      await assertOwned(userId, workflowId);
      const token = newToken();
      await webhooks.saveToken({ workflowId, userId, token, createdAt: new Date() });
      return { path: hookPath(workflowId, token) };
    },

    /**
     * Public endpoint. An unknown workflow and a wrong token get the same 404,
     * so a caller learns nothing about which workflow ids exist.
     */
    async receive(workflowId: string, token: string, body: unknown): Promise<string> {
      const hook = await webhooks.findByWorkflow(workflowId);
      if (!hook || !tokensMatch(hook.token, token)) throw notFound();

      const workflow = await workflows.findOwned(hook.userId, workflowId);
      if (!workflow) throw notFound();
      if (!hasWebhookTrigger(workflow.graph)) throw conflict('This workflow has no webhook trigger node.');

      const trigger = asTriggerPayload(body);
      if (!trigger) throw invalid('Send a JSON object as the request body.');

      return startRun({ userId: hook.userId, workflowId, trigger, source: 'webhook' });
    },
  };
}

export type WebhookUseCases = ReturnType<typeof makeWebhookUseCases>;
