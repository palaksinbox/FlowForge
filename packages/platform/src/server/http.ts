import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { z } from 'zod';
import { AppError, invalid, unauthorized, type ErrorKind } from './errors';

declare module 'fastify' {
  interface FastifyRequest {
    /** Set by the auth slice's guard on routes that require a signed-in user. */
    userId?: string;
  }
}

/** A preHandler that authenticates the request and sets `req.userId`, or replies 401. */
export type UserGuard = (req: FastifyRequest, reply: FastifyReply) => Promise<void>;

/** The signed-in user's id. Only call it on routes protected by a UserGuard. */
export function userIdOf(req: FastifyRequest): string {
  if (!req.userId) throw unauthorized();
  return req.userId;
}

/** Validates a request body (or query) and turns the first problem into a 400 naming the field. */
export function parseInput<S extends z.ZodType>(schema: S, data: unknown): z.infer<S> {
  const result = schema.safeParse(data ?? {});
  if (result.success) return result.data;
  const issue = result.error.issues[0];
  throw invalid(`${String(issue.path[0] ?? 'request')}: ${issue.message}`);
}

const STATUS: Record<ErrorKind, number> = {
  invalid: 400,
  unauthorized: 401,
  not_found: 404,
  conflict: 409,
  too_many: 429,
};

/**
 * One error format for every route: { error: "message" }.
 * AppError maps by kind; other 4xx errors (body too large, bad JSON, engine validation) keep their status;
 * anything else is a 500 with a generic message, and is logged.
 */
export function installErrorHandler(app: FastifyInstance) {
  app.setErrorHandler((err: { statusCode?: number; message: string }, req, reply) => {
    const status = statusFor(err);
    if (status >= 500) req.log.error({ err }, 'unhandled error');
    reply.code(status).send({ error: status >= 500 ? 'Something went wrong on the server.' : err.message });
  });
}

function statusFor(err: unknown): number {
  if (err instanceof AppError) return STATUS[err.kind];
  const code = Number((err as { statusCode?: unknown }).statusCode);
  return code >= 400 && code < 500 ? code : 500;
}

export const CSRF_HEADER = 'x-flowforge';

/**
 * Cross-site request protection for cookie sessions, in three layers:
 *   1. the session cookie is SameSite=Strict;
 *   2. every state-changing request must carry a custom header, which a cross-site form or image cannot send;
 *   3. when the browser sends an Origin, it must be this site.
 * Public token-authenticated routes (webhooks) are exempt.
 */
export function installCsrfGuard(app: FastifyInstance, opts: { exemptPrefixes: string[] }) {
  const safe = new Set(['GET', 'HEAD', 'OPTIONS']);
  app.addHook('onRequest', async (req, reply) => {
    if (safe.has(req.method)) return;
    if (opts.exemptPrefixes.some((p) => req.url.startsWith(p))) return;
    if (req.headers[CSRF_HEADER] !== '1') {
      return reply.code(403).send({ error: 'This request is missing the FlowForge header.' });
    }
    if (!sameOrigin(req.headers.origin, req.host)) {
      return reply.code(403).send({ error: 'Requests from other sites are not allowed.' });
    }
  });
}

/** No Origin (curl, server-to-server) is fine; a browser's Origin must name this host. */
function sameOrigin(origin: string | undefined, host: string): boolean {
  if (!origin) return true;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

/** The page may load code, styles, fonts and data only from this site. Inline styles are needed by the canvas. */
const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self' data:", // Vite inlines small font files as data: URLs
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

/** Browser hardening headers on every response. Turn on HSTS only when the site is served over HTTPS. */
export function installSecurityHeaders(app: FastifyInstance, opts: { hsts: boolean }) {
  app.addHook('onSend', async (_req, reply) => {
    reply.header('x-content-type-options', 'nosniff');
    reply.header('x-frame-options', 'DENY');
    reply.header('referrer-policy', 'same-origin');
    reply.header('content-security-policy', CONTENT_SECURITY_POLICY);
    if (opts.hsts) reply.header('strict-transport-security', 'max-age=15552000; includeSubDomains');
  });
}
