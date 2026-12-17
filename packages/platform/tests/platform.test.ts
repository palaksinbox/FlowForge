import Fastify from 'fastify';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  ConfigError,
  conflict,
  installCsrfGuard,
  installErrorHandler,
  installSecurityHeaders,
  notFound,
  parseEnv,
  parseInput,
  RateLimiter,
  toObjectId,
} from '../src/server';

describe('parseEnv', () => {
  const Schema = z.object({ URL: z.string('is required').min(1), PORT: z.coerce.number().default(3001) });

  it('applies defaults, coerces numbers, and treats empty strings as unset', () => {
    expect(parseEnv(Schema, { URL: 'x', PORT: '' })).toEqual({ URL: 'x', PORT: 3001 });
    expect(parseEnv(Schema, { URL: 'x', PORT: '4000' }).PORT).toBe(4000);
  });

  it('fails with one readable message naming each bad variable', () => {
    expect(() => parseEnv(Schema, {})).toThrow(ConfigError);
    expect(() => parseEnv(Schema, { PORT: 'abc' })).toThrow(/URL: is required[\s\S]*PORT/);
  });
});

describe('RateLimiter', () => {
  it('allows a burst up to capacity, refuses, then refills; keys are independent', () => {
    let now = 0;
    const limiter = new RateLimiter(3, 1, () => now);
    expect([1, 2, 3, 4].map(() => limiter.take('a'))).toEqual([true, true, true, false]);
    expect(limiter.take('b')).toBe(true);
    now += 1000;
    expect(limiter.take('a')).toBe(true);
    expect(limiter.take('a')).toBe(false);
  });
});

describe('toObjectId', () => {
  it('treats malformed ids as missing', () => {
    expect(toObjectId('nope')).toBeNull();
    expect(toObjectId('{"$ne":1}')).toBeNull();
    expect(String(toObjectId('507f1f77bcf86cd799439011'))).toBe('507f1f77bcf86cd799439011');
  });
});

describe('HTTP conventions', () => {
  async function app() {
    const a = Fastify();
    installErrorHandler(a);
    installCsrfGuard(a, { exemptPrefixes: ['/public/'] });
    a.get('/missing', async () => {
      throw notFound();
    });
    a.post('/taken', async () => {
      throw conflict('Already taken.');
    });
    a.post('/echo', async (req) => parseInput(z.object({ n: z.number('must be a number') }), req.body));
    a.post('/public/hook', async () => ({ ok: true }));
    a.get('/boom', async () => {
      throw new Error('secret internals');
    });
    return a;
  }
  const csrf = { 'x-flowforge': '1' };

  it('maps app errors to status codes with one { error } shape', async () => {
    const a = await app();
    expect((await a.inject({ url: '/missing' })).json()).toEqual({ error: 'Not found.' });
    const taken = await a.inject({ method: 'POST', url: '/taken', headers: csrf });
    expect([taken.statusCode, taken.json()]).toEqual([409, { error: 'Already taken.' }]);
    const bad = await a.inject({ method: 'POST', url: '/echo', payload: { n: 'x' }, headers: csrf });
    expect([bad.statusCode, bad.json().error]).toEqual([400, 'n: must be a number']);
  });

  it('never leaks internal error messages', async () => {
    const res = await (await app()).inject({ url: '/boom' });
    expect(res.statusCode).toBe(500);
    expect(res.body).not.toContain('secret internals');
  });

  it('refuses state-changing requests without the FlowForge header, except public routes', async () => {
    const a = await app();
    expect((await a.inject({ method: 'POST', url: '/echo', payload: { n: 1 } })).statusCode).toBe(403);
    expect((await a.inject({ method: 'POST', url: '/echo', payload: { n: 1 }, headers: csrf })).statusCode).toBe(200);
    expect((await a.inject({ method: 'POST', url: '/public/hook', payload: {} })).statusCode).toBe(200);
    expect((await a.inject({ url: '/missing' })).statusCode).toBe(404); // GET needs no header
  });
});

describe('cross-site and browser protections', () => {
  async function app() {
    const a = Fastify();
    installErrorHandler(a);
    installCsrfGuard(a, { exemptPrefixes: ['/public/'] });
    installSecurityHeaders(a, { hsts: true });
    a.post('/echo', async () => ({ ok: true }));
    a.get('/page', async () => 'hi');
    return a;
  }
  const headers = (extra: Record<string, string>) => ({ 'x-flowforge': '1', host: 'app.example.com', ...extra });

  it('refuses writes whose Origin is another site, even with the custom header', async () => {
    const a = await app();
    const evil = await a.inject({ method: 'POST', url: '/echo', headers: headers({ origin: 'https://evil.example' }) });
    expect(evil.statusCode).toBe(403);
    const same = await a.inject({ method: 'POST', url: '/echo', headers: headers({ origin: 'https://app.example.com' }) });
    expect(same.statusCode).toBe(200);
    const noOrigin = await a.inject({ method: 'POST', url: '/echo', headers: headers({}) }); // curl, server-to-server
    expect(noOrigin.statusCode).toBe(200);
  });

  it('sends security headers and a strict content security policy', async () => {
    const res = await (await app()).inject({ url: '/page' });
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options']).toBe('DENY');
    expect(res.headers['referrer-policy']).toBe('same-origin');
    expect(res.headers['strict-transport-security']).toMatch(/max-age=\d+/);
    const csp = String(res.headers['content-security-policy']);
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("script-src 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).not.toMatch(/script-src[^;]*unsafe/);
  });
});
