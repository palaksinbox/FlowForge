import cookie from '@fastify/cookie';
import jwt from '@fastify/jwt';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { UserGuard } from '@flowforge/platform/server';

export const SESSION_COOKIE = 'ff_session';
const SESSION_SECONDS = 12 * 60 * 60;
const ISSUER = 'flowforge';
const AUDIENCE = 'flowforge-web';

export type SessionOptions = { jwtSecret: string; secureCookies: boolean };

/**
 * Registers cookie parsing and JWT verification on the ROOT Fastify instance,
 * so every slice's routes can use the guard below.
 */
export async function installSessions(app: FastifyInstance, opts: SessionOptions) {
  await app.register(cookie);
  await app.register(jwt, {
    secret: opts.jwtSecret,
    cookie: { cookieName: SESSION_COOKIE, signed: false },
    // Only HS256 tokens that FlowForge issued for its web app are accepted ("none" and other algorithms are refused).
    sign: { algorithm: 'HS256', expiresIn: SESSION_SECONDS, iss: ISSUER, aud: AUDIENCE },
    verify: { algorithms: ['HS256'], allowedIss: ISSUER, allowedAud: AUDIENCE, requiredClaims: ['iss', 'aud', 'sub', 'exp'] },
  });
}

export function startSession(app: FastifyInstance, reply: FastifyReply, userId: string, secure: boolean) {
  const token = app.jwt.sign({ sub: userId }); // payload is the user id only: a JWT is signed, not encrypted
  reply.setCookie(SESSION_COOKIE, token, {
    httpOnly: true, // scripts cannot read it
    sameSite: 'strict', // not sent on cross-site requests
    secure,
    path: '/api', // sent only to the API, never with page or asset requests
    maxAge: SESSION_SECONDS,
  });
}

export function endSession(reply: FastifyReply) {
  reply.clearCookie(SESSION_COOKIE, { path: '/api' });
}

/** The signed-in user's id, or null when there is no valid session cookie. */
export async function readSession(req: FastifyRequest): Promise<string | null> {
  try {
    return (await req.jwtVerify<{ sub: string }>()).sub;
  } catch {
    return null;
  }
}

/** Verifies the session cookie and sets req.userId, or replies 401. */
export const requireUser: UserGuard = async (req, reply) => {
  try {
    const payload = await req.jwtVerify<{ sub: string }>();
    req.userId = payload.sub;
  } catch {
    await reply.code(401).send({ error: 'Sign in to continue.' });
  }
};
