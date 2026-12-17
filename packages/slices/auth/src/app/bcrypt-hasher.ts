import bcrypt from 'bcryptjs';
import type { PasswordHasher } from './ports';

export function bcryptHasher(rounds = 10): PasswordHasher {
  return {
    hash: (password) => bcrypt.hash(password, rounds),
    verify: (password, hash) => bcrypt.compare(password, hash),
  };
}
