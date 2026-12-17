import Fastify from 'fastify';
import { describe, expect, it } from 'vitest';
import { normalizeGraph } from '@flowforge/engine';
import { installErrorHandler, type UserGuard } from '@flowforge/platform/server';
import { newToken, tokensMatch } from '../src/app/tokens';
import { buildWebhooksSlice, memoryWebhookRepository, type RunStarter } from '../src/server';


const testGuard: UserGuard = async (req, reply) => {
  const user = req.headers['x-test-user'];
  if (typeof user === 'string') req.userId = user;
  else await reply.code(401).send({ error: 'Sign in to continue.' });
};

const hookGraph = normalizeGraph({
  nodes: [{ id: 'w', type: 'webhook', config: {} }, { id: 't', type: 'transform', config: { template: '{{trigger.x}}' } }],
  edges: [{ from: 'w', to: 't' }],
});
const manualGraph = normalizeGraph({ nodes: [{ id: 'm', type: 'manual', config: {} }], edges: [] });

async function setup() {
  const started: Parameters<RunStarter>[0][] = [];
  const startRun: RunStarter = async (cmd) => {
    started.push(cmd);
    return `run${started.length}`;
  };
  const graphs: Record<string, typeof hookGraph> = { hook1: hookGraph, plain1: manualGraph };
  const workflows = {
    findOwned: async (userId: string, id: string) => (userId === 'ann' && graphs[id] ? { id, graph: graphs[id] } : null),
  };
  const slice = buildWebhooksSlice({ webhooks: memoryWebhookRepository(), workflows, startRun });
  const app = Fastify();
  installErrorHandler(app);
  await app.register(slice.routes(testGuard), { prefix: '/api' });
  const call = (method: string, url: string, user?: string, body?: unknown) =>
    app.inject({ method: method as 'GET', url: url.startsWith('/api') ? url : `/api${url}`, payload: body as object, headers: user ? { 'x-test-user': user } : {} });
  return { call, started };
}

describe('webhooks slice', () => {
  it('gives the owner a stable secret URL, and 404 to anyone else', async () => {
    const { call } = await setup();
    const first = (await call('GET', '/workflows/hook1/webhook', 'ann')).json().path;
    expect(first).toMatch(/^\/api\/hooks\/hook1\/[a-f0-9]{64}$/);
    expect((await call('GET', '/workflows/hook1/webhook', 'ann')).json().path).toBe(first);
    expect((await call('GET', '/workflows/hook1/webhook', 'bob')).statusCode).toBe(404);
  });

  it('a POST with the right token starts a run with the body as trigger', async () => {
    const { call, started } = await setup();
    const path = (await call('GET', '/workflows/hook1/webhook', 'ann')).json().path;
    const res = await call('POST', path, undefined, { x: 42 });
    expect(res.statusCode).toBe(202);
    expect(res.json()).toEqual({ runId: 'run1' });
    expect(started).toEqual([{ userId: 'ann', workflowId: 'hook1', trigger: { x: 42 }, source: 'webhook' }]);
  });

  it('wrong token and unknown workflow both answer 404', async () => {
    const { call } = await setup();
    await call('GET', '/workflows/hook1/webhook', 'ann');
    expect((await call('POST', `/hooks/hook1/${'0'.repeat(64)}`, undefined, {})).statusCode).toBe(404);
    expect((await call('POST', `/hooks/nope/${'0'.repeat(64)}`, undefined, {})).statusCode).toBe(404);
  });

  it('rotating the token disables the old URL', async () => {
    const { call } = await setup();
    const old = (await call('GET', '/workflows/hook1/webhook', 'ann')).json().path;
    const fresh = (await call('POST', '/workflows/hook1/webhook/rotate', 'ann')).json().path;
    expect(fresh).not.toBe(old);
    expect((await call('POST', old, undefined, {})).statusCode).toBe(404);
    expect((await call('POST', fresh, undefined, {})).statusCode).toBe(202);
  });

  it('409 when the workflow has no webhook trigger; 400 for a non-object body', async () => {
    const { call } = await setup();
    const plain = (await call('GET', '/workflows/plain1/webhook', 'ann')).json().path;
    expect((await call('POST', plain, undefined, {})).statusCode).toBe(409);
    const hook = (await call('GET', '/workflows/hook1/webhook', 'ann')).json().path;
    const res = await call('POST', hook, undefined, [1, 2]);
    expect(res.statusCode).toBe(400);
  });

  it('tokens are 32 random bytes and compare exactly', () => {
    const t = newToken();
    expect(t).toMatch(/^[a-f0-9]{64}$/);
    expect(newToken()).not.toBe(t);
    expect(tokensMatch(t, t)).toBe(true);
    expect(tokensMatch(t, t.slice(0, -1) + (t.endsWith('a') ? 'b' : 'a'))).toBe(false);
    expect(tokensMatch(t, 'short')).toBe(false);
  });
});
