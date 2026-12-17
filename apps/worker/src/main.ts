/** Worker process: claims queued runs from MongoDB and executes them. Run as many as you like. */
import { exitOnConfigError, jsonLogger, loadEnv, openDatabase } from '@flowforge/platform/server';
import { installProcessHandlers, startWorkerFromEnv, WorkerEnvSchema, type WorkerEnv } from '@flowforge/runtime';

let env: WorkerEnv;
try {
  env = loadEnv(WorkerEnvSchema);
} catch (e) {
  exitOnConfigError(e);
}

const database = await openDatabase(env.MONGO_URL, env.DB_NAME);
const worker = await startWorkerFromEnv(database.db, env, jsonLogger);

installProcessHandlers(jsonLogger, async () => {
  await worker.stop(env.SHUTDOWN_GRACE_MS);
  await database.close();
});
