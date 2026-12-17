import type { FastifyInstance } from 'fastify';
import { userIdOf, type UserGuard } from '@flowforge/platform/server';
import type { WebhookUseCases } from '../app/use-cases';
import type { WebhookAccepted } from '../contract';

export type WebhooksControllerOptions = { useCases: WebhookUseCases; guard: UserGuard };

type ById = { Params: { id: string } };
type Hook = { Params: { workflowId: string; token: string } };

export async function webhooksController(app: FastifyInstance, { useCases, guard }: WebhooksControllerOptions) {
  // Owner routes: see or rotate the URL.
  app.get<ById>('/workflows/:id/webhook', { preHandler: guard }, (req) => useCases.get(userIdOf(req), req.params.id));

  app.post<ById>('/workflows/:id/webhook/rotate', { preHandler: guard }, (req) =>
    useCases.rotate(userIdOf(req), req.params.id),
  );

  // Public route: authenticated by the token in the URL, not by a session.
  app.post<Hook>('/hooks/:workflowId/:token', async (req, reply) => {
    const runId = await useCases.receive(req.params.workflowId, req.params.token, req.body);
    return reply.code(202).send({ runId } satisfies WebhookAccepted);
  });
}
