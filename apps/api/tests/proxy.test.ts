import { describe, expect, it } from 'vitest';
import { bcryptHasher, buildAuthSlice, memoryUserRepository } from '@flowforge/auth/server';
import { buildRunsSlice, memoryRunStore } from '@flowforge/runs/server';
import { buildWebhooksSlice, memoryWebhookRepository } from '@flowforge/webhooks/server';
import { buildWorkflowsSlice, memoryWorkflowRepository } from '@flowforge/workflows/server';
import { mountApi } from '../src/server';

/** The full API wiring (all slices, CSRF, sessions) with in-memory storage. */
async function api(trustProxy: boolean) {
  const auth = buildAuthSlice({ users: memoryUserRepository(), hasher: bcryptHasher(4) }, { jwtSecret: 'x'.repeat(32), secureCookies: true });
  const workflows = buildWorkflowsSlice(memoryWorkflowRepository());
  const runs = buildRunsSlice({ runs: memoryRunStore(), workflows }, { maxActiveRuns: 3 });
  const webhooks = buildWebhooksSlice({ webhooks: memoryWebhookRepository(), workflows, startRun: runs.startRun });
  return mountApi({ auth, workflows, runs, webhooks, storage: { kind: 'memory', ping: async () => true } }, { trustProxy });
}

const login = (app: Awaited<ReturnType<typeof api>>, clientIp: string) =>
  app.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { email: 'q@x.io', password: 'password123' },
    headers: { 'x-flowforge': '1', 'x-forwarded-for': clientIp },
    remoteAddress: '172.18.0.5', // nginx
  });

describe('API wiring', () => {
  it('behind a trusted proxy, rate limits apply per client IP, not to everyone behind nginx', async () => {
    const app = await api(true);
    for (let i = 0; i < 10; i++) await login(app, '203.0.113.1');
    expect((await login(app, '203.0.113.1')).statusCode).toBe(429);
    expect((await login(app, '203.0.113.2')).statusCode).toBe(401); // a different user is not blocked
  });

  it('without trustProxy, X-Forwarded-For is ignored (it could be forged)', async () => {
    const app = await api(false);
    for (let i = 0; i < 10; i++) await login(app, `198.51.100.${i}`);
    expect((await login(app, '198.51.100.99')).statusCode).toBe(429);
  });

  it('reports which storage it runs on', async () => {
    const app = await api(false);
    expect((await app.inject({ url: '/api/health' })).json()).toEqual({ ok: true, storage: 'memory' });
  });
});
