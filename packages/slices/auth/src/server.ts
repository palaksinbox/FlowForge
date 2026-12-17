/**
 * Public server surface of the auth slice. Apps import only this file (as @flowforge/auth/server).
 */
import type { FastifyInstance } from 'fastify';
import type { Db } from 'mongodb';
import { authController } from './api/auth.controller';
import { installSessions, requireUser } from './api/session';
import { bcryptHasher } from './app/bcrypt-hasher';
import type { PasswordHasher, UserRepository } from './app/ports';
import { makeAuthUseCases } from './app/use-cases';
import { mongoUserRepository } from './data/mongo-user-repository';

export type AuthSliceOptions = { jwtSecret: string; secureCookies: boolean };

/** Builds the slice from its ports. Tests pass in-memory fakes here. */
export function buildAuthSlice(ports: { users: UserRepository; hasher: PasswordHasher }, opts: AuthSliceOptions) {
  const useCases = makeAuthUseCases(ports);
  return {
    /** Call once on the root app, before any routes that use `guard`. */
    install: (app: FastifyInstance) => installSessions(app, opts),
    routes: async (app: FastifyInstance) => authController(app, { useCases, secureCookies: opts.secureCookies }),
    guard: requireUser,
  };
}

/** Production wiring: MongoDB users, bcrypt hashing. */
export function createAuthSlice(db: Db, opts: AuthSliceOptions) {
  const users = mongoUserRepository(db);
  return { ...buildAuthSlice({ users, hasher: bcryptHasher() }, opts), ensureIndexes: users.ensureIndexes };
}

export { bcryptHasher } from './app/bcrypt-hasher';
export type { PasswordHasher, UserRepository } from './app/ports';
export type { User } from './domain/user';

/** In-memory adapters: tests and `npm run dev:memory` (no MongoDB, data lost on restart). */
export { memoryUserRepository } from './data/memory-user-repository';
