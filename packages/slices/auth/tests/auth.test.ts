import Fastify from 'fastify';
import { createSigner } from 'fast-jwt';
import { describe, expect, it } from 'vitest';
import { installErrorHandler, userIdOf } from '@flowforge/platform/server';
import { buildAuthSlice, memoryUserRepository, type PasswordHasher } from '../src/server';


/** Fast and obviously-not-plaintext, so the tests do not spend time in bcrypt. */
const fakeHasher: PasswordHasher = {
  hash: async (p) => `hashed:${[...p].reverse().join('')}`,
  verify: async (p, h) => h === `hashed:${[...p].reverse().join('')}`,
};

async function setup() {
  const users = memoryUserRepository();
  const slice = buildAuthSlice({ users, hasher: fakeHasher }, { jwtSecret: 'x'.repeat(32), secureCookies: true });
  const app = Fastify();
  installErrorHandler(app);
  await slice.install(app);
  await app.register(
    async (api) => {
      await api.register(slice.routes);
      api.get('/private', { preHandler: slice.guard }, (req) => ({ userId: userIdOf(req) }));
    },
    { prefix: '/api' },
  );
  let ip = 0;
  const call = (method: string, url: string, body?: unknown, cookie?: string) =>
    app.inject({
      method: method as 'GET',
      url: `/api${url}`,
      payload: body as object,
      headers: cookie ? { cookie } : {},
      remoteAddress: `10.0.0.${++ip % 250}`,
    });
  return { users, call, app };
}

const sessionCookie = (setCookie: string | string[] | undefined) => String(setCookie).split(';')[0];

describe('auth slice', () => {
  it('registers, sets a hardened session cookie, and stores only a hash', async () => {
    const { call, users } = await setup();
    const res = await call('POST', '/auth/register', { email: ' Ada@Example.io ', password: 'password123' });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ email: 'ada@example.io' });

    const cookie = String(res.headers['set-cookie']);
    expect(cookie).toMatch(/^ff_session=/);
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Strict/);
    expect(cookie).toMatch(/Secure/);
    expect(cookie).toMatch(/Path=\/api/);
    expect(JSON.stringify(users.all)).not.toContain('password123');
  });

  it('the cookie opens protected routes; without it they answer 401', async () => {
    const { call } = await setup();
    const reg = await call('POST', '/auth/register', { email: 'a@x.io', password: 'password123' });
    const cookie = sessionCookie(reg.headers['set-cookie']);
    const id = reg.json().id;
    expect((await call('GET', '/private', undefined, cookie)).json()).toEqual({ userId: id });
    expect((await call('GET', '/auth/me', undefined, cookie)).json()).toEqual({ id, email: 'a@x.io' });
    expect((await call('GET', '/private')).statusCode).toBe(401);
    expect((await call('GET', '/private', undefined, 'ff_session=forged.token.value')).statusCode).toBe(401);
  });

  it('accepts only HS256 tokens issued by FlowForge for its web app', async () => {
    const { call } = await setup();
    const reg = await call('POST', '/auth/register', { email: 'j@x.io', password: 'password123' });
    const id = reg.json().id;
    const key = 'x'.repeat(32);
    const forged = [
      createSigner({ key, algorithm: 'HS256' })({ sub: id }), // right secret, but no issuer or audience
      createSigner({ key, algorithm: 'HS256', iss: 'someone-else', aud: 'flowforge-web' })({ sub: id }),
      createSigner({ key, algorithm: 'HS512', iss: 'flowforge', aud: 'flowforge-web' })({ sub: id }),
      createSigner({ algorithm: 'none' })({ sub: id, iss: 'flowforge', aud: 'flowforge-web' }),
    ];
    for (const token of forged) {
      expect((await call('GET', '/private', undefined, `ff_session=${token}`)).statusCode).toBe(401);
    }
    const real = sessionCookie(reg.headers['set-cookie']);
    expect((await call('GET', '/private', undefined, real)).statusCode).toBe(200);
  });

  it('duplicate email is 409; wrong password and unknown email give the same 401', async () => {
    const { call } = await setup();
    await call('POST', '/auth/register', { email: 'a@x.io', password: 'password123' });
    expect((await call('POST', '/auth/register', { email: 'A@x.io', password: 'password123' })).statusCode).toBe(409);
    expect((await call('POST', '/auth/login', { email: 'a@x.io', password: 'password123' })).statusCode).toBe(200);
    const wrong = await call('POST', '/auth/login', { email: 'a@x.io', password: 'nope-nope' });
    const unknown = await call('POST', '/auth/login', { email: 'zz@x.io', password: 'nope-nope' });
    expect([wrong.statusCode, unknown.statusCode]).toEqual([401, 401]);
    expect(wrong.json()).toEqual(unknown.json());
  });

  it('validates input and names the field', async () => {
    const { call } = await setup();
    const res = await call('POST', '/auth/register', { email: 'not-an-email', password: 'password123' });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toMatch(/^email:/);
    expect((await call('POST', '/auth/register', { email: 'a@x.io', password: 'short' })).json().error).toMatch(/^password:/);
  });

  it('session reports the signed-in user, or null without an error', async () => {
    const { call } = await setup();
    expect((await call('GET', '/auth/session')).json()).toEqual({ user: null });
    expect((await call('GET', '/auth/session', undefined, 'ff_session=forged')).json()).toEqual({ user: null });
    const reg = await call('POST', '/auth/register', { email: 's@x.io', password: 'password123' });
    const res = await call('GET', '/auth/session', undefined, sessionCookie(reg.headers['set-cookie']));
    expect([res.statusCode, res.json()]).toEqual([200, { user: { id: reg.json().id, email: 's@x.io' } }]);
  });

  it('logout clears the cookie', async () => {
    const { call } = await setup();
    const res = await call('POST', '/auth/logout');
    expect(res.statusCode).toBe(204);
    expect(String(res.headers['set-cookie'])).toMatch(/ff_session=;/);
  });

  it('rate limits sign-in attempts to 10 per minute per IP', async () => {
    const { app } = await setup();
    const codes: number[] = [];
    for (let i = 0; i < 12; i++) {
      const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'q@x.io', password: 'password123' }, remoteAddress: '10.9.9.9' });
      codes.push(res.statusCode);
    }
    expect(codes.slice(0, 10).every((c) => c === 401)).toBe(true);
    expect(codes.slice(10)).toEqual([429, 429]);
  });
});
