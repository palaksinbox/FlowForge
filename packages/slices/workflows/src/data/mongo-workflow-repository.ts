import type { Db, ObjectId } from 'mongodb';
import type { Graph } from '@flowforge/engine';
import { toObjectId } from '@flowforge/platform/server';
import type { WorkflowRepository } from '../app/ports';
import type { Workflow } from '../domain/workflow';

type WorkflowDocument = {
  _id: ObjectId;
  userId: string;
  name: string;
  graph: Graph;
  createdAt: Date;
  updatedAt: Date;
};

function toWorkflow({ _id, ...rest }: WorkflowDocument): Workflow {
  return { id: String(_id), ...rest };
}

/** The only code that reads or writes the `workflows` collection. */
export function mongoWorkflowRepository(db: Db): WorkflowRepository & { ensureIndexes(): Promise<void> } {
  const workflows = db.collection<WorkflowDocument>('workflows');

  return {
    async ensureIndexes() {
      await workflows.createIndex({ userId: 1, updatedAt: -1 });
    },

    async insert(workflow) {
      const result = await workflows.insertOne(workflow as WorkflowDocument);
      return { ...workflow, id: String(result.insertedId) };
    },

    async listByUser(userId, limit) {
      const docs = await workflows.find({ userId }).sort({ updatedAt: -1 }).limit(limit).toArray();
      return docs.map(toWorkflow);
    },

    async findOwned(userId, id) {
      const _id = toObjectId(id);
      const doc = _id ? await workflows.findOne({ _id, userId }) : null;
      return doc ? toWorkflow(doc) : null;
    },

    async update(userId, id, changes) {
      const _id = toObjectId(id);
      if (!_id) return null;
      const doc = await workflows.findOneAndUpdate({ _id, userId }, { $set: changes }, { returnDocument: 'after' });
      return doc ? toWorkflow(doc) : null;
    },

    async remove(userId, id) {
      const _id = toObjectId(id);
      if (!_id) return false;
      return (await workflows.deleteOne({ _id, userId })).deletedCount === 1;
    },
  };
}
