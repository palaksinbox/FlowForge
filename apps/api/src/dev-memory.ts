/**
 * `npm run dev:memory`: the whole backend (API + worker) in one process with in-memory storage.
 * For trying FlowForge or working on the UI without MongoDB. Data is lost when the process stops,
 * and there is a single worker, so this is NOT how to run it for real (use main.ts and the worker app).
 */
import { bcryptHasher, buildAuthSlice, memoryUserRepository } from '@flowforge/auth/server';
import { buildHandlers } from '@flowforge/nodes';
import { jsonLogger } from '@flowforge/platform/server';
import { buildRunsSlice, memoryRunStore } from '@flowforge/runs/server';
import { startRunWorker } from '@flowforge/runs/worker';
import { buildWebhooksSlice, memoryWebhookRepository } from '@flowforge/webhooks/server';
import { buildWorkflowsSlice, memoryWorkflowRepository } from '@flowforge/workflows/server';
import { mountApi } from './server';

const port = Number(process.env.PORT ?? 3001);
const runStore = memoryRunStore();

const auth = buildAuthSlice({ users: memoryUserRepository(), hasher: bcryptHasher(8) }, { jwtSecret: 'dev-memory-only-secret-not-for-production', secureCookies: false });
const workflows = buildWorkflowsSlice(memoryWorkflowRepository());
const runs = buildRunsSlice({ runs: runStore, workflows }, { maxActiveRuns: 10 });
const webhooks = buildWebhooksSlice({ webhooks: memoryWebhookRepository(), workflows, startRun: runs.startRun });

const app = await mountApi(
  { auth, workflows, runs, webhooks, storage: { kind: 'memory', ping: async () => true } },
  { logger: false, webDist: process.env.WEB_DIST },
);

const handlers = buildHandlers({
  llm: { baseUrl: process.env.LLM_BASE_URL ?? 'https://api.openai.com/v1', apiKey: process.env.LLM_API_KEY ?? '', model: process.env.LLM_MODEL ?? '' },
  allowHosts: process.env.SSRF_ALLOW_HOSTS ?? '',
});
const worker = startRunWorker(runStore, handlers, { leaseMs: 10_000, pollMs: 200, concurrency: 4, runTimeoutMs: 600_000 }, jsonLogger);

async function shutdown() {
  await worker.stop();
  await app.close();
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

await app.listen({ port, host: '127.0.0.1' });
console.log(`FlowForge (in-memory) API and worker on http://127.0.0.1:${port}. Data is lost when this stops.`);
