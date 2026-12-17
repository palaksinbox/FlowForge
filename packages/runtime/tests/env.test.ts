import { describe, expect, it } from 'vitest';
import { ConfigError, parseEnv } from '@flowforge/platform/server';
import { ApiEnvSchema, WorkerEnvSchema } from '../src';

const secret = 'a'.repeat(32);

describe('API environment', () => {
  it('applies defaults; secure cookies on, proxy trust and worker off', () => {
    expect(parseEnv(ApiEnvSchema, { MONGO_URL: 'mongodb://x', JWT_SECRET: secret })).toMatchObject({
      DB_NAME: 'flowforge',
      PORT: 3001,
      MAX_ACTIVE_RUNS: 10,
      COOKIE_SECURE: true,
      TRUST_PROXY: false,
      RUN_WORKER: false,
    });
  });

  it('turns on the single-service mode', () => {
    const env = parseEnv(ApiEnvSchema, { MONGO_URL: 'm', JWT_SECRET: secret, RUN_WORKER: 'true', WEB_DIST: '/app/web' });
    expect([env.RUN_WORKER, env.WEB_DIST]).toEqual([true, '/app/web']);
  });

  it('requires a 256-bit-sized JWT secret and names every bad variable', () => {
    expect(() => parseEnv(ApiEnvSchema, {})).toThrow(ConfigError);
    expect(() => parseEnv(ApiEnvSchema, { JWT_SECRET: 'a'.repeat(16) })).toThrow(/MONGO_URL[\s\S]*JWT_SECRET: must be at least 32/);
  });
});

describe('worker environment', () => {
  it('treats empty strings as unset and applies defaults', () => {
    const env = parseEnv(WorkerEnvSchema, { MONGO_URL: 'mongodb://x', LLM_API_KEY: '', LLM_MODEL: '' });
    expect(env).toMatchObject({ POLL_MS: 1000, LEASE_MS: 30_000, RUN_TIMEOUT_MS: 600_000, CONCURRENCY: 4, SHUTDOWN_GRACE_MS: 25_000 });
    expect(env.LLM_BASE_URL).toMatch(/openai/);
  });

  it('requires MONGO_URL', () => {
    expect(() => parseEnv(WorkerEnvSchema, {})).toThrow(ConfigError);
  });
});
