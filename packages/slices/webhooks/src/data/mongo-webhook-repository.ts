import type { Db, ObjectId } from 'mongodb';
import type { WebhookRepository } from '../app/ports';
import type { Webhook } from '../domain/webhook';

type WebhookDocument = Webhook & { _id: ObjectId };

const toWebhook = ({ _id: _ignored, ...rest }: WebhookDocument): Webhook => rest;

/** The only code that reads or writes the `webhooks` collection. */
export function mongoWebhookRepository(db: Db): WebhookRepository & { ensureIndexes(): Promise<void> } {
  const webhooks = db.collection<WebhookDocument>('webhooks');

  return {
    async ensureIndexes() {
      await webhooks.createIndex({ workflowId: 1 }, { unique: true });
    },

    async findByWorkflow(workflowId) {
      const doc = await webhooks.findOne({ workflowId });
      return doc ? toWebhook(doc) : null;
    },

    async findOrCreate(webhook) {
      const doc = await webhooks.findOneAndUpdate(
        { workflowId: webhook.workflowId },
        { $setOnInsert: webhook },
        { upsert: true, returnDocument: 'after' },
      );
      return doc ? toWebhook(doc) : webhook;
    },

    async saveToken({ workflowId, userId, token, createdAt }) {
      await webhooks.updateOne(
        { workflowId },
        { $set: { token }, $setOnInsert: { workflowId, userId, createdAt } },
        { upsert: true },
      );
    },
  };
}
