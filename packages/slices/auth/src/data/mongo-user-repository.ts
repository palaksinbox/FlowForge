import type { Db, ObjectId } from 'mongodb';
import { toObjectId } from '@flowforge/platform/server';
import type { UserRepository } from '../app/ports';
import type { User } from '../domain/user';

type UserDocument = { _id: ObjectId; email: string; hash: string; createdAt: Date };

const DUPLICATE_KEY = 11000;

function toUser(doc: UserDocument): User {
  return { id: String(doc._id), email: doc.email, passwordHash: doc.hash, createdAt: doc.createdAt };
}

/** The only code that reads or writes the `users` collection. */
export function mongoUserRepository(db: Db): UserRepository & { ensureIndexes(): Promise<void> } {
  const users = db.collection<UserDocument>('users');

  return {
    async ensureIndexes() {
      await users.createIndex({ email: 1 }, { unique: true });
    },

    async findByEmail(email) {
      const doc = await users.findOne({ email });
      return doc ? toUser(doc) : null;
    },

    async findById(id) {
      const _id = toObjectId(id);
      const doc = _id ? await users.findOne({ _id }) : null;
      return doc ? toUser(doc) : null;
    },

    async insert(user) {
      try {
        const result = await users.insertOne({ email: user.email, hash: user.passwordHash, createdAt: user.createdAt } as UserDocument);
        return String(result.insertedId);
      } catch (e) {
        if ((e as { code?: number }).code === DUPLICATE_KEY) return 'duplicate';
        throw e;
      }
    },
  };
}
