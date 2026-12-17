/** Process wiring shared by the deployable apps: environment schemas and worker start-up. */
export { ApiEnvSchema, WorkerEnvSchema, type ApiEnv, type WorkerEnv } from './env';
export { startWorkerFromEnv } from './worker';
export { installProcessHandlers } from './process';
