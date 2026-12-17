import type { Db, ObjectId } from 'mongodb';
import type { Graph, NodeState, RunStatus } from '@flowforge/engine';
import { toObjectId } from '@flowforge/platform/server';
import type { NewRun, RunQueue, RunRepository } from '../app/ports';
import { ACTIVE_STATUSES, type Run, type RunSource } from '../domain/run';

/**
 * The only code that reads or writes the `runs` collection.
 * The API uses it as a RunRepository, the worker as a RunQueue.
 */
type RunDocument = {
  _id: ObjectId;
  userId: string;
  workflowId: string;
  workflowName: string;
  graph: Graph;
  trigger: Record<string, unknown>;
  source: RunSource;
  status: RunStatus;
  nodes: Record<string, NodeState>;
  error?: string;
  cancelRequested?: boolean;
  createdAt: Date;
  startedAt?: Date;
  finishedAt?: Date;
  activeMs?: number;
  segmentStartedAt?: Date;
  lease?: { owner: string; until: Date };
};

const FINISHED_TTL_SECONDS = 30 * 24 * 60 * 60;

function toRun(doc: RunDocument): Run {
  const { _id, lease: _lease, ...rest } = doc;
  return { ...rest, id: String(_id), nodes: rest.nodes ?? {}, cancelRequested: !!rest.cancelRequested, activeMs: rest.activeMs ?? 0 };
}

/** Node ids are validated by the engine and the decision rule, so they are safe as field names here. */
const nodeField = (nodeId: string, key?: string) => (key ? `nodes.${nodeId}.${key}` : `nodes.${nodeId}`);

export function mongoRunStore(db: Db): RunRepository & RunQueue & { ensureIndexes(): Promise<void> } {
  const runs = db.collection<RunDocument>('runs');

  /** Builds the filter for a user's run, or null when the id is malformed (treated as "not found"). */
  const owned = (userId: string, id: string) => {
    const _id = toObjectId(id);
    return _id && { _id, userId };
  };
  const leased = (id: string, owner: string) => {
    const _id = toObjectId(id);
    return _id && { _id, 'lease.owner': owner };
  };

  return {
    async ensureIndexes() {
      await runs.createIndex({ userId: 1, workflowId: 1, createdAt: -1 });
      await runs.createIndex({ status: 1, 'lease.until': 1 }); // the claim query
      await runs.createIndex({ finishedAt: 1 }, { expireAfterSeconds: FINISHED_TTL_SECONDS });
    },

    // ---- RunRepository (API) ----

    async insert(run: NewRun) {
      const result = await runs.insertOne(run as RunDocument);
      return String(result.insertedId);
    },

    countActive(userId) {
      return runs.countDocuments({ userId, status: { $in: ACTIVE_STATUSES } });
    },

    async findOwned(userId, id) {
      const filter = owned(userId, id);
      const doc = filter && (await runs.findOne(filter));
      return doc ? toRun(doc) : null;
    },

    async listByWorkflow(userId, workflowId, limit) {
      const docs = await runs
        .find({ userId, workflowId }, { projection: { graph: 0, nodes: 0, trigger: 0, lease: 0 } })
        .sort({ createdAt: -1 })
        .limit(limit)
        .toArray();
      return docs.map((d) => toRun({ ...d, graph: { nodes: [], edges: [] }, nodes: {}, trigger: {} }));
    },

    async cancelIfUnclaimed(userId, id) {
      const filter = owned(userId, id);
      if (!filter) return false;
      const result = await runs.updateOne(
        { ...filter, status: { $in: ['queued', 'waiting'] }, lease: { $exists: false } },
        { $set: { status: 'cancelled', finishedAt: new Date() }, $unset: { segmentStartedAt: '' } },
      );
      return result.matchedCount === 1;
    },

    async requestCancel(userId, id) {
      const filter = owned(userId, id);
      if (!filter) return false;
      const result = await runs.updateOne({ ...filter, status: 'running' }, { $set: { cancelRequested: true } });
      return result.matchedCount === 1;
    },

    async approve(userId, id, nodeId, output) {
      const filter = owned(userId, id);
      if (!filter) return false;
      const result = await runs.updateOne(
        { ...filter, status: 'waiting', [nodeField(nodeId, 'status')]: 'waiting' },
        {
          $set: {
            status: 'queued',
            [nodeField(nodeId, 'status')]: 'succeeded',
            [nodeField(nodeId, 'output')]: output,
            [nodeField(nodeId, 'finishedAt')]: new Date().toISOString(),
          },
        },
      );
      return result.matchedCount === 1;
    },

    async reject(userId, id, nodeId) {
      const filter = owned(userId, id);
      if (!filter) return false;
      const now = new Date();
      const result = await runs.updateOne(
        { ...filter, status: 'waiting', [nodeField(nodeId, 'status')]: 'waiting' },
        {
          $set: {
            status: 'failed',
            error: `${nodeId}: rejected`,
            finishedAt: now,
            [nodeField(nodeId, 'status')]: 'failed',
            [nodeField(nodeId, 'error')]: 'rejected',
            [nodeField(nodeId, 'finishedAt')]: now.toISOString(),
          },
        },
      );
      return result.matchedCount === 1;
    },

    // ---- RunQueue (worker) ----

    async claim(owner, leaseMs) {
      const now = new Date();
      const doc = await runs.findOneAndUpdate(
        {
          status: { $in: ['queued', 'running'] },
          $or: [{ lease: { $exists: false } }, { 'lease.until': { $lt: now } }],
        },
        {
          $set: { status: 'running', lease: { owner, until: new Date(now.getTime() + leaseMs) } },
          // $min keeps an existing value: a run resumed after a crash keeps its first start and its segment start.
          $min: { startedAt: now, segmentStartedAt: now },
        },
        { sort: { createdAt: 1 }, returnDocument: 'after' },
      );
      return doc ? toRun(doc) : null;
    },

    async heartbeat(id, owner, leaseMs) {
      const filter = leased(id, owner);
      if (!filter) return null;
      const doc = await runs.findOneAndUpdate(
        filter,
        { $set: { 'lease.until': new Date(Date.now() + leaseMs) } },
        { projection: { cancelRequested: 1 } },
      );
      return doc ? { cancelRequested: !!doc.cancelRequested } : null;
    },

    async saveNode(id, owner, nodeId, state) {
      const filter = leased(id, owner);
      if (!filter) return false;
      const result = await runs.updateOne(filter, { $set: { [nodeField(nodeId)]: state } });
      return result.matchedCount === 1;
    },

    async finish(id, owner, { status, activeMs, error }) {
      const filter = leased(id, owner);
      if (!filter) return;
      const set: Partial<RunDocument> = { status, activeMs };
      if (status !== 'waiting') set.finishedAt = new Date();
      if (error) set.error = error;
      await runs.updateOne(filter, { $set: set, $unset: { lease: '', segmentStartedAt: '' } });
    },

    async release(id, owner, activeMs) {
      const filter = leased(id, owner);
      if (!filter) return;
      await runs.updateOne(filter, { $set: { activeMs }, $unset: { lease: '', segmentStartedAt: '' } });
    },
  };
}
