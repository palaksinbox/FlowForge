import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { bcryptHasher, buildAuthSlice, memoryUserRepository } from '@flowforge/auth/server';
import { buildRunsSlice, memoryRunStore } from '@flowforge/runs/server';
import { buildWebhooksSlice, memoryWebhookRepository } from '@flowforge/webhooks/server';
import { buildWorkflowsSlice, memoryWorkflowRepository } from '@flowforge/workflows/server';
import { mountApi } from '../src/server';

function fakeDist() {
  const dir = mkdtempSync(join(tmpdir(), 'ff-dist-'));
  mkdirSync(join(dir, 'assets'));
  writeFileSync(join(dir, 'index.html'), '<!doctype html><div id="root"></div>');
  writeFileSync(join(dir, 'assets', 'app-abc123.js'), 'console.log(1)');
  writeFileSync(join(dir, 'favicon.svg'), '<svg/>');
  return dir;
}

async function singleService() {
  const auth = buildAuthSlice({ users: memoryUserRepository(), hasher: bcryptHasher(4) }, { jwtSecret: 'x'.repeat(32), secureCookies: true });
  const workflows = buildWorkflowsSlice(memoryWorkflowRepository());
  const runs = buildRunsSlice({ runs: memoryRunStore(), workflows }, { maxActiveRuns: 3 });
  const webhooks = buildWebhooksSlice({ webhooks: memoryWebhookRepository(), workflows, startRun: runs.startRun });
  return mountApi({ auth, workflows, runs, webhooks, storage: { kind: 'memory', ping: async () => true } }, { webDist: fakeDist(), secureCookies: true });
}

const page = { accept: 'text/html,application/xhtml+xml' };

describe('single-service web hosting', () => {
  it('serves the app shell, with security headers, for any client-side route', async () => {
    const app = await singleService();
    for (const url of ['/', '/workflows/507f1f77bcf86cd799439011?mode=runs']) {
      const res = await app.inject({ url, headers: page });
      expect(res.statusCode).toBe(200);
      expect(res.body).toContain('<div id="root">');
      expect(res.headers['cache-control']).toBe('no-cache');
      expect(res.headers['content-security-policy']).toContain("default-src 'self'");
      expect(res.headers['strict-transport-security']).toBeTruthy();
    }
  });

  it('caches hashed assets for a year', async () => {
    const res = await (await singleService()).inject({ url: '/assets/app-abc123.js' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['cache-control']).toBe('public, max-age=31536000, immutable');
  });

  it('keeps the API JSON-only: unknown API paths are a JSON 404, not the app shell', async () => {
    const app = await singleService();
    const res = await app.inject({ url: '/api/nope', headers: page });
    expect([res.statusCode, res.json()]).toEqual([404, { error: 'Not found.' }]);
    expect((await app.inject({ url: '/api/live' })).json()).toEqual({ ok: true });
    expect((await app.inject({ url: '/missing.png' })).statusCode).toBe(404);
  });

  it('never serves files outside the web build, however the path is encoded', async () => {
    const app = await singleService();
    const outside = join(tmpdir(), 'ff-outside-secret.txt');
    writeFileSync(outside, 'TOP-SECRET');
    for (const url of ['/../ff-outside-secret.txt', '/%2e%2e/ff-outside-secret.txt', '/assets/..%2f..%2fff-outside-secret.txt', '/assets/%2e%2e%2f%2e%2e%2fff-outside-secret.txt', '//..//ff-outside-secret.txt']) {
      const res = await app.inject({ url });
      expect(res.body, url).not.toContain('TOP-SECRET');
    }
  });

  it('refuses to start without a built web app', async () => {
    const auth = buildAuthSlice({ users: memoryUserRepository(), hasher: bcryptHasher(4) }, { jwtSecret: 'x'.repeat(32), secureCookies: true });
    const workflows = buildWorkflowsSlice(memoryWorkflowRepository());
    const runs = buildRunsSlice({ runs: memoryRunStore(), workflows }, { maxActiveRuns: 3 });
    const webhooks = buildWebhooksSlice({ webhooks: memoryWebhookRepository(), workflows, startRun: runs.startRun });
    await expect(mountApi({ auth, workflows, runs, webhooks, storage: { kind: 'memory', ping: async () => true } }, { webDist: '/nowhere' })).rejects.toThrow(/no index.html/);
  });
});
