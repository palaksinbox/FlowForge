import { describe, expect, it } from 'vitest';
import { NodeError, type Handler } from '@flowforge/engine';
import { silentLogger } from '@flowforge/platform/server';
import { processRun } from '../src/app/queue/process-run';
import { startRunWorker } from '../src/app/queue/run-worker';
import type { NewRun } from '../src/app/ports';
import { approvalGraph, graphOf, memoryRunStore, simpleGraph, waitFor } from './fakes';

const handlers: Record<string, Handler> = {
  manual: async ({ ctx }) => ({ output: ctx.trigger ?? {} }),
  transform: async ({ config }) => ({ output: { text: config.template } }),
  approval: async ({ config }) => ({ wait: { output: { message: config.message } } }),
};

const newRun = (graph = simpleGraph(), extra: Partial<NewRun> = {}): NewRun => ({
  userId: 'u1',
  workflowId: 'w1',
  workflowName: 'W',
  graph,
  trigger: { name: 'Ada' },
  source: 'manual',
  status: 'queued',
  nodes: {},
  cancelRequested: false,
  createdAt: new Date(),
  activeMs: 0,
  ...extra,
});

const fast = { leaseMs: 300, pollMs: 10, concurrency: 4, runTimeoutMs: 60_000 };

describe('run worker (in-memory queue)', () => {
  it('runs a queued run to success and stores each node', async () => {
    const store = memoryRunStore();
    const id = await store.insert(newRun());
    const worker = startRunWorker(store, handlers, fast, silentLogger);
    await waitFor(() => store.rows.get(id)!.status === 'succeeded');
    const run = store.rows.get(id)!;
    expect(run.nodes.t.status).toBe('succeeded');
    expect(run.lease).toBeUndefined();
    expect(run.finishedAt).toBeInstanceOf(Date);
    await worker.stop();
  });

  it('pauses at an approval, records the time used, and frees the lease', async () => {
    const store = memoryRunStore();
    const id = await store.insert(newRun(approvalGraph()));
    const worker = startRunWorker(store, handlers, fast, silentLogger);
    await waitFor(() => store.rows.get(id)!.status === 'waiting');
    const run = store.rows.get(id)!;
    expect(run.lease).toBeUndefined();
    expect(run.segmentStartedAt).toBeUndefined();
    expect(run.activeMs).toBeGreaterThanOrEqual(0);
    await worker.stop();
  });

  it('regression: a run approved long after the time limit still finishes', async () => {
    // Started 3 days ago, used 1 second, then waited for approval. The old code measured from startedAt.
    const threeDaysAgo = new Date(Date.now() - 3 * 24 * 3600_000);
    const store = memoryRunStore();
    const id = await store.insert(
      newRun(approvalGraph(), {
        status: 'queued',
        startedAt: threeDaysAgo,
        activeMs: 1000,
        nodes: {
          m: { status: 'succeeded', attempts: 1, output: {} },
          ap: { status: 'succeeded', attempts: 1, output: { approved: true } },
        },
      }),
    );
    const worker = startRunWorker(store, handlers, { ...fast, runTimeoutMs: 10 * 60_000 }, silentLogger);
    await waitFor(() => ['succeeded', 'failed'].includes(store.rows.get(id)!.status));
    expect(store.rows.get(id)!).toMatchObject({ status: 'succeeded', nodes: { t: { status: 'succeeded' } } });
    await worker.stop();
  });

  it('fails a run that uses up its execution time, naming the limit', async () => {
    const store = memoryRunStore();
    const slow: Handler = () => new Promise((r) => setTimeout(() => r({ output: {} }), 600));
    const g = graphOf(
      [
        { id: 'm', type: 'manual', config: {} },
        { id: 'a', type: 'transform', config: { template: 'x' } },
        { id: 'b', type: 'transform', config: { template: 'y' } },
        { id: 'c', type: 'transform', config: { template: 'z' } },
      ],
      [
        { from: 'm', to: 'a' },
        { from: 'a', to: 'b' },
        { from: 'b', to: 'c' },
      ],
    );
    const id = await store.insert(newRun(g));
    const worker = startRunWorker(store, { ...handlers, transform: slow }, { ...fast, runTimeoutMs: 1000 }, silentLogger);
    await waitFor(() => store.rows.get(id)!.status === 'failed', 5000);
    expect(store.rows.get(id)!.error).toBe('The run exceeded its 1 second limit.');
    expect(store.rows.get(id)!.nodes.c).toBeUndefined();
    await worker.stop();
  }, 10_000);

  it('cancels at a node boundary when the owner asks', async () => {
    const store = memoryRunStore();
    const slowA: Handler = async ({ node }) => {
      await new Promise((r) => setTimeout(r, node.id === 'a' ? 400 : 5));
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
    const id = await store.insert(newRun(g));
    const worker = startRunWorker(store, { ...handlers, transform: slowA }, fast, silentLogger);
    await waitFor(() => store.rows.get(id)!.nodes.a?.status === 'running');
    expect(await store.requestCancel('u1', id)).toBe(true);
    await waitFor(() => store.rows.get(id)!.status === 'cancelled');
    expect(store.rows.get(id)!.nodes.b).toBeUndefined();
    await worker.stop();
  });

  it('resumes on another worker after a crash, without re-running finished nodes', async () => {
    const store = memoryRunStore();
    const ran: string[] = [];
    let hang = true;
    const h: Record<string, Handler> = {
      manual: async ({ node }) => (ran.push(node.id), { output: {} }),
      transform: async ({ node }) => {
        ran.push(node.id);
        if (node.id === 'slow' && hang) await new Promise(() => {}); // never returns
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
    const id = await store.insert(newRun(g));
    const a = startRunWorker(store, h, fast, silentLogger);
    await waitFor(() => store.rows.get(id)!.nodes.slow?.status === 'running');

    a.abandon(); // crash: no more heartbeats, no more writes
    hang = false;
    const b = startRunWorker(store, h, fast, silentLogger);
    await waitFor(() => store.rows.get(id)!.status === 'succeeded', 5000);

    expect(ran.filter((n) => n === 'm')).toHaveLength(1);
    expect(store.rows.get(id)!.nodes.end.status).toBe('succeeded');
    await b.stop();
  });

  it('retries a retryable failure up to the node type limit', async () => {
    const store = memoryRunStore();
    let calls = 0;
    const flaky: Handler = async () => {
      if (++calls < 3) throw new NodeError('flaky', true);
      return { output: { ok: true } };
    };
    const g = graphOf(
      [
        { id: 'm', type: 'manual', config: {} },
        { id: 'h', type: 'http', config: { url: 'https://x.example', method: 'GET' } },
      ],
      [{ from: 'm', to: 'h' }],
    );
    const id = await store.insert(newRun(g));
    const worker = startRunWorker(store, { ...handlers, http: flaky }, fast, silentLogger);
    await waitFor(() => store.rows.get(id)!.status === 'succeeded', 8000);
    expect(store.rows.get(id)!.nodes.h.attempts).toBe(3);
    await worker.stop();
  }, 10_000);

  it('a worker that lost its lease writes nothing', async () => {
    const store = memoryRunStore();
    const id = await store.insert(newRun());
    const run = (await store.claim('a', 1000))!;
    store.rows.get(id)!.lease = { owner: 'b', until: Date.now() + 10_000 }; // another worker took over
    await processRun(run, {
      queue: store,
      handlers,
      owner: 'a',
      leaseMs: 1000,
      runTimeoutMs: 60_000,
      logger: silentLogger,
      isStopping: () => false,
      isAbandoned: () => false,
    });
    expect(store.rows.get(id)!.status).toBe('running');
    expect(store.rows.get(id)!.nodes).toEqual({});
  });
});
