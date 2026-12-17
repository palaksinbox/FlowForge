/**
 * End to end through every slice: real MongoDB, real sessions, real worker.
 * Skipped unless MONGO_URL_TEST is set (`npm run test:integration` refuses to run without it).
 */
import { MongoClient, type Db } from 'mongodb';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildHandlers } from '@flowforge/nodes';
import { silentLogger } from '@flowforge/platform/server';
import { createRunWorker, type RunWorker } from '@flowforge/runs/worker';
import { buildApi } from '../src/server';

const MONGO_URL = process.env.MONGO_URL_TEST;

const graph = (extra: unknown[] = [], edges: unknown[] = []) => ({
  nodes: [{ id: 'm', type: 'manual', config: {} }, { id: 't', type: 'transform', config: { template: 'hi {{trigger.name}}' } }, ...extra],
  edges: [{ from: 'm', to: 't' }, ...edges],
});

describe.skipIf(!MONGO_URL)('API end to end (real MongoDB)', () => {
  let client: MongoClient;
  let db: Db;
  let app: Awaited<ReturnType<typeof buildApi>>;
  let worker: RunWorker;
  let ipCounter = 0;

  beforeAll(async () => {
    client = await MongoClient.connect(MONGO_URL!, { ignoreUndefined: true });
    db = client.db(`flowforge_test_api_${process.pid}`);
    app = await buildApi(db, { jwtSecret: 'x'.repeat(32), secureCookies: true, maxActiveRuns: 3 });
    const runs = createRunWorker(db, buildHandlers({ llm: { baseUrl: 'http://x', apiKey: '', model: '' } }), { leaseMs: 1500, pollMs: 50, concurrency: 4, runTimeoutMs: 60_000 }, silentLogger);
    worker = runs.start();
  });
  afterAll(async () => {
    await worker.stop();
    await app.close();
    await db.dropDatabase();
    await client.close();
  });

  /** A browser-like client: keeps the session cookie and sends the CSRF header. */
  function browser() {
    let cookie = '';
    const ip = `10.1.0.${++ipCounter}`;
    return async (method: string, url: string, body?: unknown) => {
      const res = await app.inject({
        method: method as 'GET',
        url: `/api${url}`,
        payload: body as object,
        headers: { 'x-flowforge': '1', ...(cookie ? { cookie } : {}) },
        remoteAddress: ip,
      });
      const set = res.headers['set-cookie'];
      if (set) cookie = String(set).split(';')[0];
      return res;
    };
  }
  async function signedIn(email: string) {
    const call = browser();
    expect((await call('POST', '/auth/register', { email, password: 'password123' })).statusCode).toBe(201);
    return call;
  }
  const until = async (check: () => Promise<boolean>, ms = 15_000) => {
    const start = Date.now();
    while (Date.now() - start < ms) {
      if (await check()) return;
      await new Promise((r) => setTimeout(r, 50));
    }
    throw new Error('timed out');
  };

  it('health reports MongoDB', async () => {
    expect((await app.inject({ url: '/api/health' })).json()).toEqual({ ok: true, storage: 'mongodb' });
  });

  it('stores passwords hashed with bcrypt and enforces unique emails', async () => {
    await signedIn('hash@x.io');
    const stored = await db.collection('users').findOne({ email: 'hash@x.io' });
    expect(JSON.stringify(stored)).not.toContain('password123');
    expect(stored?.hash).toMatch(/^\$2[aby]\$/);
    const again = browser();
    expect((await again('POST', '/auth/register', { email: 'hash@x.io', password: 'password123' })).statusCode).toBe(409);
  });

  it('refuses writes without the CSRF header, even with a valid session', async () => {
    const call = await signedIn('csrf@x.io');
    const cookie = String((await call('POST', '/auth/login', { email: 'csrf@x.io', password: 'password123' })).headers['set-cookie']).split(';')[0];
    const res = await app.inject({ method: 'POST', url: '/api/workflows', payload: { name: 'w', graph: graph() }, headers: { cookie } });
    expect(res.statusCode).toBe(403);
  });

  it('runs a workflow end to end: create, run, watch it succeed', async () => {
    const call = await signedIn('e2e@x.io');
    const wf = (await call('POST', '/workflows', { name: 'Hello', graph: graph() })).json();
    const { runId } = (await call('POST', `/workflows/${wf.id}/runs`, { payload: { name: 'Ada' } })).json();
    await until(async () => (await call('GET', `/runs/${runId}`)).json().status === 'succeeded');
    const run = (await call('GET', `/runs/${runId}`)).json();
    expect(run.nodes.t.output).toEqual({ text: 'hi Ada' });

    const events = await call('GET', `/runs/${runId}/events`);
    expect(events.headers['content-type']).toBe('text/event-stream');
    expect(events.body).toContain('"status":"succeeded"');
  });

  it('snapshots the graph at start and enforces the active-run quota', async () => {
    const call = await signedIn('quota@x.io');
    const wf = (await call('POST', '/workflows', { name: 'Q', graph: graph([{ id: 'ap', type: 'approval', config: {} }], [{ from: 't', to: 'ap' }]) })).json();
    const first = (await call('POST', `/workflows/${wf.id}/runs`, {})).json().runId;
    await call('PUT', `/workflows/${wf.id}`, { name: 'Renamed' });
    expect((await call('GET', `/runs/${first}`)).json().workflowName).toBe('Q');
    await call('POST', `/workflows/${wf.id}/runs`, {});
    await call('POST', `/workflows/${wf.id}/runs`, {});
    expect((await call('POST', `/workflows/${wf.id}/runs`, {})).statusCode).toBe(429);
  });

  it('pauses for approval, resumes after the owner approves; other users get 404', async () => {
    const owner = await signedIn('approve@x.io');
    const other = await signedIn('other@x.io');
    const g = graph([{ id: 'ap', type: 'approval', config: { message: 'Ship it?' } }, { id: 'done', type: 'transform', config: { template: 'shipped' } }], [{ from: 't', to: 'ap' }, { from: 'ap', to: 'done' }]);
    const wf = (await owner('POST', '/workflows', { name: 'Approve', graph: g })).json();
    const { runId } = (await owner('POST', `/workflows/${wf.id}/runs`, {})).json();
    await until(async () => (await owner('GET', `/runs/${runId}`)).json().status === 'waiting');

    expect((await other('POST', `/runs/${runId}/nodes/ap/decision`, { approved: true })).statusCode).toBe(404);
    expect((await owner('POST', `/runs/${runId}/nodes/ap/decision`, { approved: true })).statusCode).toBe(202);
    await until(async () => (await owner('GET', `/runs/${runId}`)).json().status === 'succeeded');
    expect((await owner('GET', `/runs/${runId}`)).json().nodes.ap.output).toMatchObject({ approved: true, message: 'Ship it?' });
  });

  it('webhook: secret URL starts a run; wrong token 404; no webhook node 409; body over 1 MB 413', async () => {
    const call = await signedIn('hook@x.io');
    const hookGraph = {
      nodes: [{ id: 'w', type: 'webhook', config: {} }, { id: 't', type: 'transform', config: { template: '{{trigger.x}}' } }],
      edges: [{ from: 'w', to: 't' }],
    };
    const wf = (await call('POST', '/workflows', { name: 'Hook', graph: hookGraph })).json();
    const { path } = (await call('GET', `/workflows/${wf.id}/webhook`)).json();

    const ok = await app.inject({ method: 'POST', url: path, payload: { x: 42 } }); // no session, no CSRF header
    expect(ok.statusCode).toBe(202);
    await until(async () => (await call('GET', `/runs/${ok.json().runId}`)).json().status === 'succeeded');
    expect((await call('GET', `/runs/${ok.json().runId}`)).json()).toMatchObject({ source: 'webhook', nodes: { t: { output: { text: '42' } } } });

    expect((await app.inject({ method: 'POST', url: `/api/hooks/${wf.id}/${'0'.repeat(64)}`, payload: {} })).statusCode).toBe(404);
    const plain = (await call('POST', '/workflows', { name: 'Plain', graph: graph() })).json();
    const plainPath = (await call('GET', `/workflows/${plain.id}/webhook`)).json().path;
    expect((await app.inject({ method: 'POST', url: plainPath, payload: {} })).statusCode).toBe(409);
    const big = await app.inject({ method: 'POST', url: path, payload: 'x'.repeat(1_100_000), headers: { 'content-type': 'application/json' } });
    expect(big.statusCode).toBe(413);
  });

  it('cancels a queued run and answers 409 afterwards', async () => {
    await worker.stop(); // keep the next run queued
    const call = await signedIn('cancel@x.io');
    const wf = (await call('POST', '/workflows', { name: 'C', graph: graph() })).json();
    const { runId } = (await call('POST', `/workflows/${wf.id}/runs`, {})).json();
    expect((await call('POST', `/runs/${runId}/cancel`)).statusCode).toBe(202);
    expect((await call('GET', `/runs/${runId}`)).json().status).toBe('cancelled');
    expect((await call('POST', `/runs/${runId}/cancel`)).statusCode).toBe(409);
  });
});
