import type { FastifyInstance } from 'fastify';
import { parseInput, streamSnapshots, userIdOf, type UserGuard } from '@flowforge/platform/server';
import type { CancelRun, Decide, ReadRuns, StartRun } from '../app/user';
import { DecisionSchema, ListRunsQuerySchema, StartRunSchema, type StartRunResponse } from '../contract';

export type RunsControllerOptions = {
  guard: UserGuard;
  startRun: StartRun;
  readRuns: ReadRuns;
  cancelRun: CancelRun;
  decide: Decide;
  /** How often the live view re-reads the run. */
  streamIntervalMs: number;
};

type ById = { Params: { id: string } };
type ByNode = { Params: { id: string; nodeId: string } };

export async function runsController(app: FastifyInstance, opts: RunsControllerOptions) {
  app.addHook('preHandler', opts.guard);

  app.post<ById>('/workflows/:id/runs', async (req, reply) => {
    const { payload } = parseInput(StartRunSchema, req.body);
    const runId = await opts.startRun({ userId: userIdOf(req), workflowId: req.params.id, trigger: payload, source: 'manual' });
    return reply.code(202).send({ runId } satisfies StartRunResponse);
  });

  app.get<ById>('/workflows/:id/runs', (req) => {
    const { limit } = parseInput(ListRunsQuerySchema, req.query);
    return opts.readRuns.list(userIdOf(req), req.params.id, limit);
  });

  app.get<ById>('/runs/:id', (req) => opts.readRuns.get(userIdOf(req), req.params.id));

  /** Live updates as Server-Sent Events. Answers 404 before streaming when the run is not the user's. */
  app.get<ById>('/runs/:id/events', async (req, reply) => {
    const userId = userIdOf(req);
    await opts.readRuns.get(userId, req.params.id); // throws not found
    await streamSnapshots(req, reply, {
      load: () => opts.readRuns.snapshot(userId, req.params.id),
      intervalMs: opts.streamIntervalMs,
    });
  });

  app.post<ById>('/runs/:id/cancel', async (req, reply) => {
    await opts.cancelRun(userIdOf(req), req.params.id);
    return reply.code(202).send({ ok: true });
  });

  app.post<ByNode>('/runs/:id/nodes/:nodeId/decision', async (req, reply) => {
    const { approved } = parseInput(DecisionSchema, req.body);
    await opts.decide(userIdOf(req), req.params.id, req.params.nodeId, approved);
    return reply.code(202).send({ ok: true });
  });
}
