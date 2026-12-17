import { conflict, unauthorized } from '@flowforge/platform/server';
import type { SessionUser } from '../contract';
import { EMAIL_TAKEN, INVALID_LOGIN } from '../domain/user';
import type { PasswordHasher, UserRepository } from './ports';

export type AuthDeps = { users: UserRepository; hasher: PasswordHasher };

export function makeAuthUseCases({ users, hasher }: AuthDeps) {
  // Compared against when the email is unknown, so both failures take the same time.
  const dummyHash = hasher.hash('not-a-real-password');

  return {
    async register(email: string, password: string): Promise<SessionUser> {
      const id = await users.insert({ email, passwordHash: await hasher.hash(password), createdAt: new Date() });
      if (id === 'duplicate') throw conflict(EMAIL_TAKEN);
      return { id, email };
    },

    /** One message for an unknown email and a wrong password, so callers cannot probe for accounts. */
    async signIn(email: string, password: string): Promise<SessionUser> {
      const user = await users.findByEmail(email);
      const ok = await hasher.verify(password, user?.passwordHash ?? (await dummyHash));
      if (!user || !ok) throw unauthorized(INVALID_LOGIN);
      return { id: user.id, email: user.email };
    },

    /** Null when the account no longer exists. */
    async findUser(id: string): Promise<SessionUser | null> {
      const user = await users.findById(id);
      return user ? { id: user.id, email: user.email } : null;
    },

    async currentUser(id: string): Promise<SessionUser> {
      const user = await users.findById(id);
      if (!user) throw unauthorized();
      return { id: user.id, email: user.email };
    },
  };
}

export type AuthUseCases = ReturnType<typeof makeAuthUseCases>;
