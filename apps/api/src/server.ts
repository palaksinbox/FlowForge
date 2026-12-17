/**
 * Composition root of the API: builds each slice, connects slices through their ports, and mounts the routes.
 * This is the only place that knows about more than one slice.
 */
import Fastify, { type FastifyInstance } from 'fastify';
import type { Db } from 'mongodb';
import { createAuthSlice, type buildAuthSlice } from '@flowforge/auth/server';
import { installCsrfGuard, installErrorHandler, installSecurityHeaders, pingDatabase, type UserGuard } from '@flowforge/platform/server';
import { createRunsSlice } from '@flowforge/runs/server';
import { createWebhooksSlice, PUBLIC_HOOK_PREFIX } from '@flowforge/webhooks/server';
import { createWorkflowsSlice } from '@flowforge/workflows/server';
import { serveWebApp } from './web-host';

export type ApiOptions = {
  jwtSecret: string;
  secureCookies: boolean;
  maxActiveRuns: number;
  /** Read the client IP from X-Forwarded-For (only behind a proxy you control). */
  trustProxy?: boolean;
  /** Serve the built web app from this folder (single-service deployment). */
  webDist?: string;
  logger?: boolean;
};

type RoutesFor = (guard: UserGuard) => (app: FastifyInstance) => Promise<void>;

/** What mountApi needs from the slices, whatever storage they use. */
export type ApiParts = {
  auth: ReturnType<typeof buildAuthSlice>;
  workflows: { routes: RoutesFor };
  runs: { routes: RoutesFor };
  webhooks: { routes: RoutesFor };
  /** Which storage backs the slices, and whether it answers. */
  storage: { kind: 'mongodb' | 'memory'; ping: () => Promise<boolean> };
};

/** Production API on MongoDB. */
export async function buildApi(db: Db, opts: ApiOptions) {
  const auth = createAuthSlice(db, { jwtSecret: opts.jwtSecret, secureCookies: opts.secureCookies });
  const workflows = createWorkflowsSlice(db);
  const runs = createRunsSlice(db, workflows, { maxActiveRuns: opts.maxActiveRuns });
  const webhooks = createWebhooksSlice(db, workflows, runs.startRun);

  await Promise.all([auth.ensureIndexes(), workflows.ensureIndexes(), runs.ensureIndexes(), webhooks.ensureIndexes()]);
  return mountApi({ auth, workflows, runs, webhooks, storage: { kind: 'mongodb', ping: () => pingDatabase(db) } }, opts);
}

/** Shared HTTP setup: error format, CSRF check, security headers, sessions, every slice's routes under /api, and optionally the web app. */
export async function mountApi(parts: ApiParts, opts: Partial<Pick<ApiOptions, 'logger' | 'trustProxy' | 'webDist' | 'secureCookies'>>) {
  const app = Fastify({ logger: opts.logger ?? false, bodyLimit: 1024 * 1024, trustProxy: opts.trustProxy ?? false });
  installErrorHandler(app);
  installCsrfGuard(app, { exemptPrefixes: [PUBLIC_HOOK_PREFIX] });
  installSecurityHeaders(app, { hsts: opts.secureCookies ?? false });
  await parts.auth.install(app);

  await app.register(
    async (api) => {
      // Liveness: the process answers. Readiness (/health): the database answers too.
      api.get('/live', async () => ({ ok: true }));
      api.get('/health', async (_req, reply) => {
        const ok = await parts.storage.ping();
        return reply.code(ok ? 200 : 503).send({ ok, storage: parts.storage.kind });
      });
      await api.register(parts.auth.routes);
      await api.register(parts.workflows.routes(parts.auth.guard));
      await api.register(parts.runs.routes(parts.auth.guard));
      await api.register(parts.webhooks.routes(parts.auth.guard));
    },
    { prefix: '/api' },
  );

  if (opts.webDist) await serveWebApp(app, opts.webDist);
  return app;
}
