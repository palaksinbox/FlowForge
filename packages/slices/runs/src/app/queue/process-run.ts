import { executeRun, type Handler, type NodeType, type Outcome } from '@flowforge/engine';
import type { Logger } from '@flowforge/platform/server';
import { remainingMs, timeLimitError, usedMs } from '../../domain/budget';
import { failureSummary, type Run } from '../../domain/run';
import type { RunQueue } from '../ports';

export type ProcessRunDeps = {
  queue: RunQueue;
  handlers: Partial<Record<NodeType, Handler>>;
  owner: string;
  leaseMs: number;
  runTimeoutMs: number;
  logger: Logger;
  /** True once the worker is shutting down gracefully: unfinished runs are handed back. */
  isStopping: () => boolean;
  /** True once the worker was abandoned (simulated crash): it stops writing anything at all. */
  isAbandoned: () => boolean;
};

/**
 * Executes one claimed run until it succeeds, fails, pauses for approval, is cancelled,
 * runs out of time, or this worker loses its lease.
 */
export async function processRun(run: Run, deps: ProcessRunDeps): Promise<void> {
  const { queue, owner, logger } = deps;
  const log = (message: string, fields: Record<string, unknown> = {}) => logger('info', message, { runId: run.id, ...fields });
  const spentMs = () => usedMs(run, new Date());

  let leaseLost = false;
  let cancelled = run.cancelRequested;
  let timedOut = false;

  if (cancelled) {
    await queue.finish(run.id, owner, { status: 'cancelled', activeMs: spentMs() });
    return log('run cancelled before start');
  }

  const alive = () => !leaseLost && !cancelled && !timedOut && !deps.isStopping() && !deps.isAbandoned();

  const heartbeat = setInterval(async () => {
    if (deps.isAbandoned()) return;
    try {
      const lease = await queue.heartbeat(run.id, owner, deps.leaseMs);
      if (!lease) leaseLost = true;
      else if (lease.cancelRequested) cancelled = true;
    } catch (e) {
      // The lease stays valid until it expires, so one failed heartbeat is not fatal.
      logger('warn', 'heartbeat failed', { runId: run.id, error: (e as Error).message });
    }
  }, Math.max(250, Math.floor(deps.leaseMs / 3)));

  const timer = setTimeout(() => (timedOut = true), remainingMs(run, deps.runTimeoutMs, new Date()));

  try {
    log('run started', { resumed: Object.keys(run.nodes).length > 0 });
    const outcome = await executeRun({
      graph: run.graph,
      trigger: run.trigger,
      nodes: run.nodes,
      handlers: deps.handlers,
      alive,
      save: async (nodeId, state) => {
        if (deps.isAbandoned()) return;
        log(`node ${state.status}`, { nodeId, attempts: state.attempts, ms: state.ms });
        if (!(await queue.saveNode(run.id, owner, nodeId, state))) leaseLost = true;
      },
    });
    await settle(outcome);
    log(`run ${outcome}`);
  } catch (e) {
    logger('error', 'run crashed', { runId: run.id, error: (e as Error).message });
    if (!deps.isAbandoned()) {
      await queue.finish(run.id, owner, { status: 'failed', activeMs: spentMs(), error: 'The worker hit an internal error while running this workflow.' });
    }
  } finally {
    clearInterval(heartbeat);
    clearTimeout(timer);
  }

  /** Records how the segment ended. After a lost lease another worker owns the run, so nothing is written. */
  async function settle(outcome: Outcome) {
    const activeMs = spentMs();
    if (deps.isAbandoned() || leaseLost) return;

    if (outcome === 'succeeded' || outcome === 'waiting') return queue.finish(run.id, owner, { status: outcome, activeMs });
    if (outcome === 'failed') return queue.finish(run.id, owner, { status: 'failed', activeMs, error: failureSummary(run.nodes) });

    // aborted: find out why
    if (timedOut) {
      return queue.finish(run.id, owner, { status: 'failed', activeMs, error: timeLimitError(deps.runTimeoutMs) });
    }
    if (cancelled) return queue.finish(run.id, owner, { status: 'cancelled', activeMs });
    if (deps.isStopping()) return queue.release(run.id, owner, activeMs);
  }
}
