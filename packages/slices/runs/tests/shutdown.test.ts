/**
 * Graceful shutdown of the run worker (in-memory queue; the same scenarios run on MongoDB in
 * mongo-run-store.integration.test.ts).
 */
import { describe, expect, it } from 'vitest';
import type { Handler } from '@flowforge/engine';
import { silentLogger } from '@flowforge/platform/server';
import type { NewRun, RunQueue } from '../src/app/ports';
import { startRunWorker } from '../src/app/queue/run-worker';
import { graphOf, memoryRunStore, waitFor } from './fakes';

const chain = () =>
  graphOf(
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

const newRun = (): NewRun => ({
  userId: 'u1',
  workflowId: 'w1',
  workflowName: 'W',
  graph: chain(),
  trigger: {},
  source: 'manual',
  status: 'queued',
  nodes: {},
  cancelRequested: false,
  createdAt: new Date(),
  activeMs: 0,
});

const opts = { leaseMs: 10_000, pollMs: 10, concurrency: 2, runTimeoutMs: 60_000 };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** A handler for `a` that takes `ms`, counting how often each node ran. */
function slowA(ms: number, ran: string[]): Record<string, Handler> {
  return {
    manual: async ({ node }) => (ran.push(node.id), { output: {} }),
    transform: async ({ node }) => {
      ran.push(node.id);
      if (node.id === 'a') await sleep(ms);
      return { output: { done: node.id } };
    },
  };
}

describe('run worker shutdown', () => {
  it('a claim that arrives after shutdown began is handed back unrun', async () => {
    const store = memoryRunStore();
    const id = await store.insert(newRun());
    let releaseClaim!: () => void;
    const gate = new Promise<void>((r) => (releaseClaim = r));
    const slowClaim: RunQueue = { ...store, claim: async (owner, leaseMs) => (await gate, store.claim(owner, leaseMs)) };
    const ran: string[] = [];

    const worker = startRunWorker(slowClaim, slowA(0, ran), opts, silentLogger);
    await sleep(20); // the claim is now in flight
    const stopped = worker.stop(1000);
    releaseClaim();
    await stopped;

    expect(ran).toEqual([]);
    expect(store.rows.get(id)!.lease).toBeUndefined(); // free for the next worker right away
    expect(store.rows.get(id)!.nodes).toEqual({});
  });

  it('lets the running node finish within the grace period, keeps its result, and hands the run back', async () => {
    const store = memoryRunStore();
    const id = await store.insert(newRun());
    const ran: string[] = [];
    const worker = startRunWorker(store, slowA(300, ran), opts, silentLogger);
    await waitFor(() => store.rows.get(id)!.nodes.a?.status === 'running');

    await worker.stop(2000);

    const run = store.rows.get(id)!;
    expect(run.nodes.a.status).toBe('succeeded'); // finished and saved during the drain
    expect(run.nodes.b).toBeUndefined(); // no new node started after shutdown began
    expect(run.lease).toBeUndefined();

    const next = startRunWorker(store, slowA(0, ran), opts, silentLogger);
    await waitFor(() => store.rows.get(id)!.status === 'succeeded');
    expect(ran.filter((n) => n === 'a')).toHaveLength(1); // not repeated
    await next.stop();
  });

  it('when a node outlasts the grace period, hands the run back at once and ignores the late result', async () => {
    const store = memoryRunStore();
    const id = await store.insert(newRun());
    const ran: string[] = [];
    const worker = startRunWorker(store, slowA(800, ran), opts, silentLogger);
    await waitFor(() => store.rows.get(id)!.nodes.a?.status === 'running');

    const t0 = Date.now();
    await worker.stop(100);
    expect(Date.now() - t0).toBeLessThan(500); // did not wait for the node
    expect(store.rows.get(id)!.lease).toBeUndefined(); // claimable now, not after the 10 s lease

    await sleep(900); // the abandoned node finishes in the background
    expect(store.rows.get(id)!.nodes.a.status).toBe('running'); // its late result was not written

    const next = startRunWorker(store, slowA(0, ran), opts, silentLogger);
    await waitFor(() => store.rows.get(id)!.status === 'succeeded');
    await next.stop();
  });

  it('stop() is safe to call twice (two shutdown signals)', async () => {
    const worker = startRunWorker(memoryRunStore(), {}, opts, silentLogger);
    await Promise.all([worker.stop(50), worker.stop(50)]);
  });
});
