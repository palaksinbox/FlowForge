/**
 * Environment variables for every deployable, in one place.
 * apps/api reads ApiEnvSchema; apps/worker reads WorkerEnvSchema;
 * the single-service deployment (API with RUN_WORKER=true) reads both.
 */
import { z } from 'zod';

const flag = (fallback: 'true' | 'false') =>
  z
    .enum(['true', 'false'])
    .default(fallback)
    .transform((v) => v === 'true');

const Database = {
  MONGO_URL: z.string('is required, for example mongodb://localhost:27017').min(1),
  DB_NAME: z.string().min(1).default('flowforge'),
};

export const ApiEnvSchema = z.object({
  ...Database,
  JWT_SECRET: z.string('is required').min(32, 'must be at least 32 characters (use a random 256-bit value)'),
  PORT: z.coerce.number().int().positive().default(3001),
  MAX_ACTIVE_RUNS: z.coerce.number().int().positive().default(10),
  /** Send the session cookie only over HTTPS. Browsers also accept it on http://localhost. */
  COOKIE_SECURE: flag('true'),
  /** true behind a reverse proxy you control (nginx, Render), so rate limits see the client's IP. */
  TRUST_PROXY: flag('false'),
  /** Also run the worker inside this process (single-service deployment). */
  RUN_WORKER: flag('false'),
  /** Serve the built web app from this folder (single-service deployment). */
  WEB_DIST: z.string().optional(),
});

export const WorkerEnvSchema = z.object({
  ...Database,
  LEASE_MS: z.coerce.number().int().min(1000).default(30_000),
  POLL_MS: z.coerce.number().int().min(50).default(1000),
  CONCURRENCY: z.coerce.number().int().min(1).max(64).default(4),
  /**
   * On shutdown, how long a running node may finish before its run is handed back to another worker.
   * Keep it below the platform's kill timeout (Render: 30 s by default) minus a few seconds for closing up.
   */
  SHUTDOWN_GRACE_MS: z.coerce.number().int().min(0).max(290_000).default(25_000),
  /** Execution time per run. Time paused at an approval does not count. */
  RUN_TIMEOUT_MS: z.coerce.number().int().min(1000).default(600_000),
  LLM_BASE_URL: z.string().url().default('https://api.openai.com/v1'),
  LLM_API_KEY: z.string().default(''),
  LLM_MODEL: z.string().default(''),
  /** Comma-separated host:port pairs the HTTP node may reach even though they are private. Local development only. */
  SSRF_ALLOW_HOSTS: z.string().default(''),
});

export type ApiEnv = z.infer<typeof ApiEnvSchema>;
export type WorkerEnv = z.infer<typeof WorkerEnvSchema>;
