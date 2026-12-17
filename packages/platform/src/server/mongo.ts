import { MongoClient, ObjectId, type Db } from 'mongodb';

export type Database = { db: Db; close: () => Promise<void> };

/** Opens one connection pool. Each app opens it once in main.ts and passes `db` to the slices it wires. */
export async function openDatabase(url: string, name: string): Promise<Database> {
  const client = await MongoClient.connect(url, { ignoreUndefined: true });
  return { db: client.db(name), close: () => client.close() };
}

export async function pingDatabase(db: Db): Promise<boolean> {
  try {
    await db.command({ ping: 1 });
    return true;
  } catch {
    return false;
  }
}

/** Ids arrive from URLs. Anything that is not a 24-character hex string is treated as "no such document". */
export function toObjectId(id: string): ObjectId | null {
  return /^[a-f\d]{24}$/i.test(id) ? new ObjectId(id) : null;
}
