import type { FastifyInstance } from 'fastify';
import { parseInput, userIdOf, type UserGuard } from '@flowforge/platform/server';
import type { WorkflowUseCases } from '../app/use-cases';
import { CreateWorkflowSchema, UpdateWorkflowSchema } from '../contract';

export type WorkflowsControllerOptions = { useCases: WorkflowUseCases; guard: UserGuard };

type ById = { Params: { id: string } };

/** CRUD for the signed-in user's workflows. */
export async function workflowsController(app: FastifyInstance, { useCases, guard }: WorkflowsControllerOptions) {
  app.addHook('preHandler', guard);

  app.get('/workflows', (req) => useCases.list(userIdOf(req)));

  app.post('/workflows', async (req, reply) => {
    const input = parseInput(CreateWorkflowSchema, req.body);
    return reply.code(201).send(await useCases.create(userIdOf(req), input));
  });

  app.get<ById>('/workflows/:id', (req) => useCases.get(userIdOf(req), req.params.id));

  app.put<ById>('/workflows/:id', (req) => {
    const input = parseInput(UpdateWorkflowSchema, req.body);
    return useCases.update(userIdOf(req), req.params.id, input);
  });

  app.delete<ById>('/workflows/:id', async (req, reply) => {
    await useCases.remove(userIdOf(req), req.params.id);
    return reply.code(204).send();
  });
}
