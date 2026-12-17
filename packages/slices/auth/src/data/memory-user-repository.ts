import type { UserRepository } from '../app/ports';
import type { User } from '../domain/user';

/** In-memory users, for tests and `npm run dev:memory`. Lost on restart. */
export function memoryUserRepository(): UserRepository & { all: User[] } {
  const all: User[] = [];
  return {
    all,
    async findByEmail(email) {
      return all.find((u) => u.email === email) ?? null;
    },
    async findById(id) {
      return all.find((u) => u.id === id) ?? null;
    },
    async insert(user) {
      if (all.some((u) => u.email === user.email)) return 'duplicate';
      const id = (all.length + 1).toString(16).padStart(24, '0');
      all.push({ ...user, id });
      return id;
    },
  };
}
