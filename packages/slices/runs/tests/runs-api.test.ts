import Fastify from 'fastify';
import { describe, expect, it } from 'vitest';
import { installErrorHandler, type UserGuard } from '@flowforge/platform/server';
import { buildRunsSlice } from '../src/server';
import { approvalGraph, memoryRunStore, memoryWorkflows, simpleGraph } from './fakes';

/** Test guard: the user id comes from a header instead of a session cookie. */
const testGuard: UserGuard = async (req, reply) => {
  const user = req.headers['x-test-user'];
  if (typeof user === 'string') req.userId = user;
  else await reply.code(401).send({ error: 'Sign in to continue.' });
};

async function setup(maxActiveRuns = 3) {
  const runs = memoryRunStore();
  const workflows = memoryWorkflows([
    { userId: 'ann', id: 'w1', name: 'Simple', graph: simpleGraph() },
    { userId: 'ann', id: 'w2', name: 'Approval', graph: approvalGraph() },
  ]);
  const slice = buildRunsSlice({ runs, workflows }, { maxActiveRuns, streamIntervalMs: 20 });
  const app = Fastify();
  installErrorHandler(app);
  await app.register(slice.routes(testGuard), { prefix: '/api' });

  const call = (method: string, url: string, user?: string, body?: unknown) =>
    app.inject({ method: method as 'GET', url: `/api${url}`, payload: body as object, headers: user ? { 'x-test-user': user } : {} });
  const start = async (workflowId = 'w1', user = 'ann') => (await call('POST', `/workflows/${workflowId}/runs`, user, {})).json().runId as string;

  /** Puts a run into "waiting at approval node ap", as the worker would. */
  const pauseAtApproval = (id: string) => {
    const r = runs.rows.get(id)!;
    r.status = 'waiting';
    r.nodes = { m: { status: 'succeeded', attempts: 1, output: {} }, ap: { status: 'waiting', attempts: 1, output: { message: 'ok?' } } };
  };
  return { app, runs, call, start, pauseAtApproval };
}

describe('runs API', () => {
  it('requires a signed-in user', async () => {
    const { call } = await setup();
    expect((await call('GET', '/runs/x')).statusCode).toBe(401);
  });

  it('queues a run with a snapshot of the graph and the payload as trigger', async () => {
    const { call, runs } = await setup();
    const res = await call('POST', '/workflows/w1/runs', 'ann', { payload: { name: 'Ada' } });
    expect(res.statusCode).toBe(202);
    const run = (await call('GET', `/runs/${res.json().runId}`, 'ann')).json();
    expect(run).toMatchObject({ status: 'queued', source: 'manual', trigger: { name: 'Ada' }, workflowName: 'Simple' });
    expect(run.graph.nodes).toHaveLength(2);
    expect(JSON.stringify(run)).not.toMatch(/lease|activeMs|segmentStartedAt/);
    expect(runs.rows.size).toBe(1);
  });

  it('rejects a payload that is not an object', async () => {
    const { call } = await setup();
    const res = await call('POST', '/workflows/w1/runs', 'ann', { payload: [1, 2] });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toMatch(/^payload:/);
  });

  it("answers 404 (not 403) for another user's workflow or run", async () => {
    const { call, start } = await setup();
    expect((await call('POST', '/workflows/w1/runs', 'bob', {})).statusCode).toBe(404);
    const id = await start();
    expect((await call('GET', `/runs/${id}`, 'bob')).statusCode).toBe(404);
    expect((await call('POST', `/runs/${id}/cancel`, 'bob')).statusCode).toBe(404);
    expect((await call('GET', `/runs/${id}/events`, 'bob')).statusCode).toBe(404);
  });

  it('enforces the active-run quota with 429', async () => {
    const { call, start } = await setup(2);
    await start();
    await start();
    const res = await call('POST', '/workflows/w1/runs', 'ann', {});
    expect(res.statusCode).toBe(429);
    expect(res.json().error).toMatch(/2 runs in progress/);
  });

  it('lists runs newest first, without graph or node data', async () => {
    const { call, start } = await setup();
    const first = await start();
    const second = await start();
    const list = (await call('GET', '/workflows/w1/runs?limit=5', 'ann')).json();
    expect(list.map((r: { id: string }) => r.id)).toEqual([second, first]);
    expect(list[0].graph).toBeUndefined();
  });

  it('cancels a queued run at once, then answers 409', async () => {
    const { call, start } = await setup();
    const id = await start();
    expect((await call('POST', `/runs/${id}/cancel`, 'ann')).statusCode).toBe(202);
    expect((await call('GET', `/runs/${id}`, 'ann')).json().status).toBe('cancelled');
    expect((await call('POST', `/runs/${id}/cancel`, 'ann')).statusCode).toBe(409);
  });

  it('flags a running run for cancellation', async () => {
    const { call, start, runs } = await setup();
    const id = await start();
    runs.rows.get(id)!.status = 'running';
    expect((await call('POST', `/runs/${id}/cancel`, 'ann')).statusCode).toBe(202);
    expect(runs.rows.get(id)!.cancelRequested).toBe(true);
  });

  describe('approval decisions', () => {
    it('answers 409 when the step is not waiting', async () => {
      const { call, start } = await setup();
      const id = await start('w2');
      expect((await call('POST', `/runs/${id}/nodes/ap/decision`, 'ann', { approved: true })).statusCode).toBe(409);
    });

    it('approve queues the run again and keeps the approver message; a second decision is 409', async () => {
      const { call, start, pauseAtApproval } = await setup();
      const id = await start('w2');
      pauseAtApproval(id);
      expect((await call('POST', `/runs/${id}/nodes/ap/decision`, 'bob', { approved: true })).statusCode).toBe(404);
      expect((await call('POST', `/runs/${id}/nodes/ap/decision`, 'ann', { approved: true })).statusCode).toBe(202);
      expect((await call('GET', `/runs/${id}`, 'ann')).json()).toMatchObject({
        status: 'queued',
        nodes: { ap: { status: 'succeeded', output: { approved: true, message: 'ok?' } } },
      });
      expect((await call('POST', `/runs/${id}/nodes/ap/decision`, 'ann', { approved: true })).statusCode).toBe(409);
    });

    it('reject fails the run', async () => {
      const { call, start, pauseAtApproval } = await setup();
      const id = await start('w2');
      pauseAtApproval(id);
      expect((await call('POST', `/runs/${id}/nodes/ap/decision`, 'ann', { approved: false })).statusCode).toBe(202);
      expect((await call('GET', `/runs/${id}`, 'ann')).json()).toMatchObject({ status: 'failed', error: 'ap: rejected' });
    });

    it('validates the body and treats malformed node ids as not found', async () => {
      const { call, start, pauseAtApproval } = await setup();
      const id = await start('w2');
      pauseAtApproval(id);
      expect((await call('POST', `/runs/${id}/nodes/ap/decision`, 'ann', { approved: 'yes' })).statusCode).toBe(400);
      expect((await call('POST', `/runs/${id}/nodes/${encodeURIComponent('a.b')}/decision`, 'ann', { approved: true })).statusCode).toBe(404);
    });
  });

  it('streams run changes as Server-Sent Events and closes when the run finishes', async () => {
    const { call, start, runs } = await setup();
    const id = await start();
    const row = runs.rows.get(id)!;
    setTimeout(() => (row.status = 'running'), 30);
    setTimeout(() => Object.assign(row, { status: 'succeeded', finishedAt: new Date() }), 80);

    const res = await call('GET', `/runs/${id}/events`, 'ann');
    expect(res.headers['content-type']).toBe('text/event-stream');
    const frames = res.body
      .split('\n\n')
      .filter((f) => f.startsWith('data: '))
      .map((f) => JSON.parse(f.slice(6)));
    const statuses = frames.map((f) => f.status).filter(Boolean);
    expect(statuses[0]).toBe('queued');
    expect(statuses).toContain('running');
    expect(statuses.at(-1)).toBe('succeeded');
    expect(res.body).toContain('event: done');
  });
});
