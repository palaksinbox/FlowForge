/**
 * API process. With RUN_WORKER=true and WEB_DIST set, the same process also runs the worker and serves
 * the web app: the single-service deployment used on free hosting (see docs/deployment.md).
 */
import { exitOnConfigError, jsonLogger, loadEnv, openDatabase } from '@flowforge/platform/server';
import { ApiEnvSchema, installProcessHandlers, startWorkerFromEnv, WorkerEnvSchema, type ApiEnv, type WorkerEnv } from '@flowforge/runtime';
import { buildApi } from './server';

let env: ApiEnv;
let workerEnv: WorkerEnv | null = null;
try {
  env = loadEnv(ApiEnvSchema);
  if (env.RUN_WORKER) workerEnv = loadEnv(WorkerEnvSchema);
} catch (e) {
  exitOnConfigError(e);
}

const database = await openDatabase(env.MONGO_URL, env.DB_NAME);
const app = await buildApi(database.db, {
  jwtSecret: env.JWT_SECRET,
  secureCookies: env.COOKIE_SECURE,
  maxActiveRuns: env.MAX_ACTIVE_RUNS,
  trustProxy: env.TRUST_PROXY,
  webDist: env.WEB_DIST,
  logger: true,
});
const worker = workerEnv ? await startWorkerFromEnv(database.db, workerEnv, jsonLogger) : null; // the only worker in this process

installProcessHandlers(jsonLogger, async () => {
  // The worker drains first (the API keeps answering meanwhile), then the API stops, then the database.
  await worker?.stop(workerEnv?.SHUTDOWN_GRACE_MS);
  await app.close();
  await database.close();
});

await app.listen({ port: env.PORT, host: '0.0.0.0' });
