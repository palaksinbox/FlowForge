/**
 * Public worker surface of the runs slice. The worker app imports only this file (as @flowforge/runs/worker).
 */
import type { Db } from 'mongodb';
import type { Handler, NodeType } from '@flowforge/engine';
import type { Logger } from '@flowforge/platform/server';
import { startRunWorker, type RunWorker, type WorkerOptions } from './app/queue/run-worker';
import { mongoRunStore } from './data/mongo-run-store';

export function createRunWorker(db: Db, handlers: Partial<Record<NodeType, Handler>>, options: WorkerOptions, logger: Logger) {
  const store = mongoRunStore(db);
  return {
    ensureIndexes: store.ensureIndexes,
    start: (): RunWorker => startRunWorker(store, handlers, options, logger),
  };
}

export { startRunWorker, type RunWorker, type WorkerOptions } from './app/queue/run-worker';
export type { RunQueue } from './app/ports';
export { memoryRunStore } from './data/memory-run-store';
