import type { User } from '../domain/user';

export interface UserRepository {
  findByEmail(email: string): Promise<User | null>;
  findById(id: string): Promise<User | null>;
  /** Returns the new id, or 'duplicate' when the email is taken. */
  insert(user: Omit<User, 'id'>): Promise<string | 'duplicate'>;
}

export interface PasswordHasher {
  hash(password: string): Promise<string>;
  verify(password: string, hash: string): Promise<boolean>;
}
