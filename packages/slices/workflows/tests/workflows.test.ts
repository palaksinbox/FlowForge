import Fastify from 'fastify';
import { describe, expect, it } from 'vitest';
import { installErrorHandler, type UserGuard } from '@flowforge/platform/server';
import { buildWorkflowsSlice, memoryWorkflowRepository } from '../src/server';


const testGuard: UserGuard = async (req, reply) => {
  const user = req.headers['x-test-user'];
  if (typeof user === 'string') req.userId = user;
  else await reply.code(401).send({ error: 'Sign in to continue.' });
};

const graph = (extra: unknown[] = [], edges: unknown[] = []) => ({
  nodes: [{ id: 'm', type: 'manual', config: {} }, { id: 't', type: 'transform', config: { template: 'x' } }, ...extra],
  edges: [{ from: 'm', to: 't' }, ...edges],
});

async function setup() {
  const slice = buildWorkflowsSlice(memoryWorkflowRepository());
  const app = Fastify();
  installErrorHandler(app);
  await app.register(slice.routes(testGuard), { prefix: '/api' });
  const call = (method: string, url: string, user?: string, body?: unknown) =>
    app.inject({ method: method as 'GET', url: `/api${url}`, payload: body as object, headers: user ? { 'x-test-user': user } : {} });
  return { call, slice };
}

describe('workflows slice', () => {
  it('creates, lists, reads, renames and deletes', async () => {
    const { call } = await setup();
    const created = await call('POST', '/workflows', 'ann', { name: '  Daily check ', graph: graph() });
    expect(created.statusCode).toBe(201);
    const wf = created.json();
    expect(wf).toMatchObject({ name: 'Daily check', graph: { nodes: [{ id: 'm' }, { id: 't' }] } });
    expect(wf.graph.nodes[1].config).toEqual({ template: 'x' });

    expect((await call('GET', '/workflows', 'ann')).json()).toEqual([
      { id: wf.id, name: 'Daily check', nodeCount: 2, updatedAt: wf.updatedAt },
    ]);
    expect((await call('PUT', `/workflows/${wf.id}`, 'ann', { name: 'Renamed' })).json().name).toBe('Renamed');
    expect((await call('DELETE', `/workflows/${wf.id}`, 'ann')).statusCode).toBe(204);
    expect((await call('GET', `/workflows/${wf.id}`, 'ann')).statusCode).toBe(404);
  });

  it('requires a user', async () => {
    const { call } = await setup();
    expect((await call('GET', '/workflows')).statusCode).toBe(401);
  });

  it('rejects invalid graphs with 400 naming the problem', async () => {
    const { call } = await setup();
    const cycle = await call('POST', '/workflows', 'ann', { name: 'w', graph: graph([], [{ from: 't', to: 'm' }]) });
    expect(cycle.statusCode).toBe(400);
    const missingUrl = await call('POST', '/workflows', 'ann', {
      name: 'w',
      graph: { nodes: [{ id: 'h', type: 'http', config: { url: '' } }, { id: 'm', type: 'manual', config: {} }], edges: [] },
    });
    expect(missingUrl.statusCode).toBe(400);
    expect(missingUrl.json().error).toMatch(/^h:/);
    expect((await call('POST', '/workflows', 'ann', { name: '', graph: graph() })).json().error).toMatch(/^name:/);
  });

  it("answers 404 (not 403) for another user's workflow", async () => {
    const { call } = await setup();
    const wf = (await call('POST', '/workflows', 'ann', { name: 'mine', graph: graph() })).json();
    expect((await call('GET', `/workflows/${wf.id}`, 'bob')).statusCode).toBe(404);
    expect((await call('PUT', `/workflows/${wf.id}`, 'bob', { name: 'x' })).statusCode).toBe(404);
    expect((await call('DELETE', `/workflows/${wf.id}`, 'bob')).statusCode).toBe(404);
    expect((await call('GET', '/workflows', 'bob')).json()).toEqual([]);
  });

  it('gives other slices read access that returns null instead of throwing', async () => {
    const { call, slice } = await setup();
    const wf = (await call('POST', '/workflows', 'ann', { name: 'mine', graph: graph() })).json();
    expect(await slice.findOwned('ann', wf.id)).toMatchObject({ id: wf.id, name: 'mine' });
    expect(await slice.findOwned('bob', wf.id)).toBeNull();
  });
});
