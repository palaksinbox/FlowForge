import type { FastifyInstance, FastifyRequest } from 'fastify';
import { parseInput, RateLimiter, tooMany, userIdOf } from '@flowforge/platform/server';
import type { AuthUseCases } from '../app/use-cases';
import { CredentialsSchema, type SessionResponse } from '../contract';
import { endSession, readSession, requireUser, startSession } from './session';

export type AuthControllerOptions = { useCases: AuthUseCases; secureCookies: boolean };

/** POST /auth/register, POST /auth/login, POST /auth/logout, GET /auth/session, GET /auth/me */
export async function authController(app: FastifyInstance, { useCases, secureCookies }: AuthControllerOptions) {
  const limiter = new RateLimiter(10, 10 / 60); // 10 attempts per minute per IP

  const limit = (req: FastifyRequest) => {
    if (!limiter.take(req.ip)) throw tooMany('Too many attempts. Try again in a minute.');
  };

  app.post('/auth/register', async (req, reply) => {
    limit(req);
    const { email, password } = parseInput(CredentialsSchema, req.body);
    const user = await useCases.register(email, password);
    startSession(app, reply, user.id, secureCookies);
    return reply.code(201).send(user);
  });

  app.post('/auth/login', async (req, reply) => {
    limit(req);
    const { email, password } = parseInput(CredentialsSchema, req.body);
    const user = await useCases.signIn(email, password);
    startSession(app, reply, user.id, secureCookies);
    return user;
  });

  app.post('/auth/logout', async (_req, reply) => {
    endSession(reply);
    return reply.code(204).send();
  });

  /** Who is signed in, if anyone. Always 200, so checking the session never shows up as an error. */
  app.get('/auth/session', async (req): Promise<SessionResponse> => {
    const userId = await readSession(req);
    return { user: userId ? await useCases.findUser(userId) : null };
  });

  app.get('/auth/me', { preHandler: requireUser }, (req) => useCases.currentUser(userIdOf(req)));
}
