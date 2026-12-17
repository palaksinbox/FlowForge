/**
 * The MongoDB run store against a real database. Skipped unless MONGO_URL_TEST is set
 * (`npm run test:integration` refuses to run without it, so it cannot pass by skipping).
 */
import { MongoClient, ObjectId, type Db } from 'mongodb';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Handler } from '@flowforge/engine';
import { silentLogger } from '@flowforge/platform/server';
import { startRunWorker } from '../src/app/queue/run-worker';
import type { NewRun } from '../src/app/ports';
import { mongoRunStore } from '../src/data/mongo-run-store';
import { approvalGraph, graphOf, simpleGraph, waitFor } from './fakes';

const MONGO_URL = process.env.MONGO_URL_TEST;

describe.skipIf(!MONGO_URL)('mongo run store (real MongoDB)', () => {
  let client: MongoClient;
  let db: Db;
  let store: ReturnType<typeof mongoRunStore>;

  beforeAll(async () => {
    client = await MongoClient.connect(MONGO_URL!, { ignoreUndefined: true });
    db = client.db(`flowforge_test_runs_${process.pid}`);
    store = mongoRunStore(db);
    await store.ensureIndexes();
  });
  afterAll(async () => {
    await db.dropDatabase();
    await client.close();
  });

  const handlers: Record<string, Handler> = {
    manual: async ({ ctx }) => ({ output: ctx.trigger ?? {} }),
    transform: async ({ config }) => ({ output: { text: config.template } }),
    approval: async ({ config }) => ({ wait: { output: { message: config.message } } }),
  };
  const opts = { leaseMs: 1500, pollMs: 50, concurrency: 4, runTimeoutMs: 60_000 };
  const newRun = (extra: Partial<NewRun> = {}): NewRun => ({
    userId: 'u1',
    workflowId: 'w1',
    workflowName: 'W',
    graph: simpleGraph(),
    trigger: {},
    source: 'manual',
    status: 'queued',
    nodes: {},
    cancelRequested: false,
    createdAt: new Date(),
    activeMs: 0,
    ...extra,
  });
  const raw = (id: string) => db.collection('runs').findOne({ _id: new ObjectId(id) }) as Promise<Record<string, any>>;

  it('creates the claim, history and 30-day TTL indexes', async () => {
    const indexes = await db.collection('runs').indexes();
    expect(indexes.find((i) => i.key.finishedAt)?.expireAfterSeconds).toBe(30 * 24 * 3600);
    expect(indexes.some((i) => i.key.status && i.key['lease.until'])).toBe(true);
  });

  it('runs a queued run to success; the lease and segment are cleared', async () => {
    const worker = startRunWorker(store, handlers, opts, silentLogger);
    const id = await store.insert(newRun());
    await waitFor(async () => (await raw(id)).status === 'succeeded', 15_000);
    const doc = await raw(id);
    expect(doc.nodes.t.status).toBe('succeeded');
    expect(doc.lease).toBeUndefined();
    expect(doc.segmentStartedAt).toBeUndefined();
    expect(doc.finishedAt).toBeInstanceOf(Date);
    await worker.stop();
  });

  it('never executes a run twice when two workers compete (20 runs, 2 workers)', async () => {
    const counts = new Map<string, number>();
    const counting: Handler = async ({ ctx }) => {
      const k = String((ctx.trigger as { k: number }).k);
      counts.set(k, (counts.get(k) ?? 0) + 1);
      await new Promise((r) => setTimeout(r, 20));
      return { output: {} };
    };
    const h = { ...handlers, transform: counting };
    const a = startRunWorker(store, h, opts, silentLogger);
    const b = startRunWorker(store, h, opts, silentLogger);
    const ids: string[] = [];
    for (let k = 0; k < 20; k++) ids.push(await store.insert(newRun({ trigger: { k } })));
    const objectIds = ids.map((id) => new ObjectId(id));
    await waitFor(async () => (await db.collection('runs').countDocuments({ _id: { $in: objectIds }, status: 'succeeded' })) === 20, 20_000);
    expect(counts.size).toBe(20);
    expect([...counts.values()].every((n) => n === 1)).toBe(true);
    await Promise.all([a.stop(), b.stop()]);
  }, 30_000);

  it('resumes after a crash without re-running finished nodes', async () => {
    const ran: string[] = [];
    let hang = true;
    const h: Record<string, Handler> = {
      manual: async ({ node }) => (ran.push(node.id), { output: {} }),
      transform: async ({ node }) => {
        ran.push(node.id);
        if (node.id === 'slow' && hang) await new Promise(() => {});
        return { output: {} };
      },
    };
    const g = graphOf(
      [
        { id: 'm', type: 'manual', config: {} },
        { id: 'slow', type: 'transform', config: { template: 'x' } },
        { id: 'end', type: 'transform', config: { template: 'y' } },
      ],
      [
        { from: 'm', to: 'slow' },
        { from: 'slow', to: 'end' },
      ],
    );
    const a = startRunWorker(store, h, { ...opts, leaseMs: 1000 }, silentLogger);
    const id = await store.insert(newRun({ graph: g }));
    await waitFor(async () => (await raw(id)).nodes?.slow?.status === 'running', 10_000);
    const segmentBefore = (await raw(id)).segmentStartedAt as Date;

    a.abandon();
    hang = false;
    const b = startRunWorker(store, h, { ...opts, leaseMs: 1000 }, silentLogger);
    await waitFor(async () => (await raw(id)).status === 'succeeded', 20_000);

    expect(ran.filter((n) => n === 'm')).toHaveLength(1);
    // The crashed segment still counts toward the time limit ($min kept the original segment start).
    expect((await raw(id)).activeMs).toBeGreaterThanOrEqual(Date.now() - segmentBefore.getTime() - 5000);
    await b.stop();
  }, 30_000);

  it('graceful shutdown: the running node finishes and is kept; the run is handed back and finished elsewhere', async () => {
    const ran: string[] = [];
    const h = (aMs: number): Record<string, Handler> => ({
      manual: async () => ({ output: {} }),
      transform: async ({ node }) => {
        ran.push(node.id);
        if (node.id === 'a') await new Promise((r) => setTimeout(r, aMs));
        return { output: {} };
      },
    });
    const g = graphOf(
      [
        { id: 'm', type: 'manual', config: {} },
        { id: 'a', type: 'transform', config: { template: 'a' } },
        { id: 'b', type: 'transform', config: { template: 'b' } },
      ],
      [
        { from: 'm', to: 'a' },
        { from: 'a', to: 'b' },
      ],
    );
    const id = await store.insert(newRun({ graph: g }));
    const first = startRunWorker(store, h(400), { ...opts, leaseMs: 30_000 }, silentLogger);
    await waitFor(async () => (await raw(id)).nodes?.a?.status === 'running', 10_000);
    await first.stop(5000);
    const handedBack = await raw(id);
    expect(handedBack.nodes.a.status).toBe('succeeded');
    expect(handedBack.nodes.b).toBeUndefined();
    expect(handedBack.lease).toBeUndefined();

    const second = startRunWorker(store, h(0), opts, silentLogger);
    await waitFor(async () => (await raw(id)).status === 'succeeded', 10_000);
    expect(ran.filter((n) => n === 'a')).toHaveLength(1);
    await second.stop();
  }, 30_000);

  it('graceful shutdown: a node that outlasts the grace period is handed back at once, its late result ignored', async () => {
    const g = graphOf(
      [
        { id: 'm', type: 'manual', config: {} },
        { id: 'slow', type: 'transform', config: { template: 'x' } },
      ],
      [{ from: 'm', to: 'slow' }],
    );
    let slowMs = 1500;
    const h: Record<string, Handler> = {
      manual: async () => ({ output: {} }),
      transform: async () => (await new Promise((r) => setTimeout(r, slowMs)), { output: { by: slowMs } }),
    };
    const id = await store.insert(newRun({ graph: g }));
    const first = startRunWorker(store, h, { ...opts, leaseMs: 30_000 }, silentLogger);
    await waitFor(async () => (await raw(id)).nodes?.slow?.status === 'running', 10_000);
    await first.stop(100);
    expect((await raw(id)).lease).toBeUndefined(); // no 30 s wait for the lease

    slowMs = 0;
    const second = startRunWorker(store, h, opts, silentLogger);
    await waitFor(async () => (await raw(id)).status === 'succeeded', 10_000);
    await new Promise((r) => setTimeout(r, 1600)); // the first worker's node finishes now
    expect((await raw(id)).nodes.slow.output).toEqual({ by: 0 }); // its late result never overwrote the run
    await second.stop();
  }, 30_000);

  it('cancels at a node boundary', async () => {
    const slowA: Handler = async ({ node }) => {
      await new Promise((r) => setTimeout(r, node.id === 'a' ? 800 : 10));
      return { output: {} };
    };
    const g = graphOf(
      [
        { id: 'm', type: 'manual', config: {} },
        { id: 'a', type: 'transform', config: { template: 'x' } },
        { id: 'b', type: 'transform', config: { template: 'y' } },
      ],
      [
        { from: 'm', to: 'a' },
        { from: 'a', to: 'b' },
      ],
    );
    const worker = startRunWorker(store, { ...handlers, transform: slowA }, { ...opts, leaseMs: 900 }, silentLogger);
    const id = await store.insert(newRun({ graph: g }));
    await waitFor(async () => (await raw(id)).nodes?.a?.status === 'running', 10_000);
    expect(await store.requestCancel('u1', id)).toBe(true);
    await waitFor(async () => (await raw(id)).status === 'cancelled', 10_000);
    expect((await raw(id)).nodes.b).toBeUndefined();
    await worker.stop();
  });

  it('pauses at approval, approve resumes, a second decision is refused; reject fails the run', async () => {
    const worker = startRunWorker(store, handlers, opts, silentLogger);
    const id = await store.insert(newRun({ graph: approvalGraph() }));
    await waitFor(async () => (await raw(id)).status === 'waiting', 10_000);
    const paused = await raw(id);
    expect(paused.lease).toBeUndefined();
    expect(paused.segmentStartedAt).toBeUndefined();
    expect(typeof paused.activeMs).toBe('number');

    expect(await store.approve('someone-else', id, 'ap', { approved: true })).toBe(false);
    expect(await store.approve('u1', id, 'ap', { approved: true, message: 'ok?' })).toBe(true);
    expect(await store.approve('u1', id, 'ap', { approved: true })).toBe(false);
    await waitFor(async () => (await raw(id)).status === 'succeeded', 10_000);
    expect((await raw(id)).nodes.t.status).toBe('succeeded');

    const id2 = await store.insert(newRun({ graph: approvalGraph() }));
    await waitFor(async () => (await raw(id2)).status === 'waiting', 10_000);
    expect(await store.reject('u1', id2, 'ap')).toBe(true);
    expect(await raw(id2)).toMatchObject({ status: 'failed', error: 'ap: rejected' });
    await worker.stop();
  });

  it('fences writes: a worker without the lease cannot save, finish or release', async () => {
    const id = await store.insert(newRun());
    const run = await store.claim('owner-a', 60_000);
    expect(run?.id).toBe(id);
    expect(run?.segmentStartedAt).toBeInstanceOf(Date);
    expect(await store.saveNode(id, 'owner-b', 't', { status: 'succeeded', attempts: 1 })).toBe(false);
    await store.finish(id, 'owner-b', { status: 'succeeded', activeMs: 1 });
    expect((await raw(id)).status).toBe('running');
    expect(await store.heartbeat(id, 'owner-b', 1000)).toBeNull();
    expect(await store.heartbeat(id, 'owner-a', 1000)).toEqual({ cancelRequested: false });
    await store.finish(id, 'owner-a', { status: 'succeeded', activeMs: 5 });
    expect(await raw(id)).toMatchObject({ status: 'succeeded', activeMs: 5 });
  });

  it('scopes user reads, treats malformed ids as missing, and lists without heavy fields', async () => {
    const id = await store.insert(newRun({ userId: 'owner', workflowId: 'wf-list' }));
    expect(await store.findOwned('owner', id)).toMatchObject({ id, userId: 'owner' });
    expect(await store.findOwned('intruder', id)).toBeNull();
    expect(await store.findOwned('owner', 'not-an-id')).toBeNull();
    const [row] = await store.listByWorkflow('owner', 'wf-list', 5);
    expect(row.id).toBe(id);
    expect(row.graph.nodes).toEqual([]);
    expect(await store.countActive('owner')).toBe(1);
  });
});
