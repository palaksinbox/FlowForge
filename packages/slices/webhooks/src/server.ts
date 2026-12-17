/**
 * Public server surface of the webhooks slice. Apps import only this file (as @flowforge/webhooks/server).
 */
import type { FastifyInstance } from 'fastify';
import type { Db } from 'mongodb';
import type { UserGuard } from '@flowforge/platform/server';
import { webhooksController } from './api/webhooks.controller';
import type { RunStarter, WebhookRepository, WorkflowReader } from './app/ports';
import { makeWebhookUseCases } from './app/use-cases';
import { mongoWebhookRepository } from './data/mongo-webhook-repository';

/** Path prefix of the public endpoint; the API exempts it from the CSRF header check. */
export const PUBLIC_HOOK_PREFIX = '/api/hooks/';

export function buildWebhooksSlice(ports: { webhooks: WebhookRepository; workflows: WorkflowReader; startRun: RunStarter }) {
  const useCases = makeWebhookUseCases(ports);
  return {
    routes: (guard: UserGuard) => async (app: FastifyInstance) => webhooksController(app, { useCases, guard }),
  };
}

export function createWebhooksSlice(db: Db, workflows: WorkflowReader, startRun: RunStarter) {
  const webhooks = mongoWebhookRepository(db);
  return { ...buildWebhooksSlice({ webhooks, workflows, startRun }), ensureIndexes: webhooks.ensureIndexes };
}

export type { RunStarter, WebhookRepository, WorkflowReader } from './app/ports';
export type { Webhook } from './domain/webhook';

/** In-memory adapters: tests and `npm run dev:memory` (no MongoDB, data lost on restart). */
export { memoryWebhookRepository } from './data/memory-webhook-repository';
