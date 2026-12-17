import { randomBytes } from 'node:crypto';
import { hostname } from 'node:os';
import type { Handler, NodeType } from '@flowforge/engine';
import type { Logger } from '@flowforge/platform/server';
import { usedMs } from '../../domain/budget';
import type { Run } from '../../domain/run';
import type { RunQueue } from '../ports';
import { processRun } from './process-run';

export type WorkerOptions = {
  leaseMs: number;
  pollMs: number;
  concurrency: number;
  runTimeoutMs: number;
  owner?: string;
};

export type RunWorker = {
  owner: string;
  /**
   * Graceful shutdown:
   *   1. stop claiming at once (a claim already in flight is handed back unrun);
   *   2. no run starts a new node; the node running now may finish and save its result, for up to `graceMs`;
   *   3. after that, runs still busy are handed back immediately, so another worker can take them
   *      without waiting for the lease to expire. Their late results are not written.
   * Calling it twice returns the same promise.
   */
  stop(graceMs?: number): Promise<void>;
  /** Simulates a crash: stops everything without writing. Tests use it to prove another worker resumes. */
  abandon(): void;
};

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Claims runs from the queue and processes up to `concurrency` at once. Idle workers poll every `pollMs`. */
export function startRunWorker(
  queue: RunQueue,
  handlers: Partial<Record<NodeType, Handler>>,
  options: WorkerOptions,
  logger: Logger,
): RunWorker {
  const owner = options.owner ?? `${hostname()}-${process.pid}-${randomBytes(3).toString('hex')}`;
  let stopping = false;
  let abandoned = false;
  let stopped: Promise<void> | null = null;
  const inflight = new Map<string, { run: Run; job: Promise<void> }>();
  /** Runs handed back at the end of the grace period: their worker code may still be running, but must not write. */
  const forfeited = new Set<string>();

  const handBack = (run: Run) => queue.release(run.id, owner, usedMs(run, new Date()));

  function start(run: Run) {
    const job = processRun(run, {
      queue,
      handlers,
      owner,
      leaseMs: options.leaseMs,
      runTimeoutMs: options.runTimeoutMs,
      logger,
      isStopping: () => stopping,
      isAbandoned: () => abandoned || forfeited.has(run.id),
    }).finally(() => inflight.delete(run.id));
    inflight.set(run.id, { run, job });
  }

  async function claimOne(): Promise<boolean> {
    try {
      const run = await queue.claim(owner, options.leaseMs);
      if (!run) return false;
      if (stopping || abandoned) {
        // Shutdown began while this claim was in flight: give it straight back, unrun.
        if (!abandoned) await handBack(run);
        return false;
      }
      start(run);
      return true;
    } catch (e) {
      logger('error', 'claim failed', { error: (e as Error).message });
      return false;
    }
  }

  async function claimLoop() {
    while (!stopping && !abandoned) {
      if (inflight.size < options.concurrency && (await claimOne())) continue; // there may be more work waiting
      await sleep(options.pollMs);
    }
  }

  const loop = claimLoop();

  async function shutdown(graceMs: number) {
    stopping = true;
    await loop;
    const drained = await Promise.race([Promise.allSettled([...inflight.values()].map((i) => i.job)).then(() => true), sleep(graceMs).then(() => false)]);
    if (drained) return;

    const busy = [...inflight.values()].map((i) => i.run);
    logger('warn', 'shutdown grace period over: handing back runs still in progress', { owner, runIds: busy.map((r) => r.id) });
    for (const run of busy) {
      forfeited.add(run.id);
      await handBack(run);
    }
  }

  return {
    owner,
    stop(graceMs = 5000) {
      stopped ??= shutdown(graceMs);
      return stopped;
    },
    abandon() {
      abandoned = true;
    },
  };
}
