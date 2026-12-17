import type { Db } from 'mongodb';
import { buildHandlers } from '@flowforge/nodes';
import type { Logger } from '@flowforge/platform/server';
import { createRunWorker, type RunWorker } from '@flowforge/runs/worker';
import type { WorkerEnv } from './env';

/** Builds the node handlers and starts claiming runs. Used by apps/worker and by the single-service API. */
export async function startWorkerFromEnv(db: Db, env: WorkerEnv, logger: Logger): Promise<RunWorker> {
  const handlers = buildHandlers({
    llm: { baseUrl: env.LLM_BASE_URL, apiKey: env.LLM_API_KEY, model: env.LLM_MODEL },
    allowHosts: env.SSRF_ALLOW_HOSTS,
  });
  const runs = createRunWorker(
    db,
    handlers,
    { leaseMs: env.LEASE_MS, pollMs: env.POLL_MS, concurrency: env.CONCURRENCY, runTimeoutMs: env.RUN_TIMEOUT_MS },
    logger,
  );
  await runs.ensureIndexes();
  const worker = runs.start();
  logger('info', 'worker started', { owner: worker.owner, leaseMs: env.LEASE_MS, concurrency: env.CONCURRENCY });
  return worker;
}
