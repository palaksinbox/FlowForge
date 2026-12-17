import { normalizeGraph, type Graph } from '@flowforge/engine';
import type { WorkflowReader } from '../src/app/ports';

export { memoryRunStore } from '../src/data/memory-run-store';

export function memoryWorkflows(entries: { userId: string; id: string; name: string; graph: Graph }[]): WorkflowReader {
  return {
    async findOwned(userId, id) {
      const w = entries.find((e) => e.userId === userId && e.id === id);
      return w ? { id: w.id, name: w.name, graph: w.graph } : null;
    },
  };
}

export const graphOf = (nodes: unknown[], edges: unknown[]) => normalizeGraph({ nodes, edges });

export const simpleGraph = () =>
  graphOf(
    [
      { id: 'm', type: 'manual', config: {} },
      { id: 't', type: 'transform', config: { template: 'hello {{trigger.name}}' } },
    ],
    [{ from: 'm', to: 't' }],
  );

export const approvalGraph = () =>
  graphOf(
    [
      { id: 'm', type: 'manual', config: {} },
      { id: 'ap', type: 'approval', config: { message: 'ok?' } },
      { id: 't', type: 'transform', config: { template: 'done' } },
    ],
    [
      { from: 'm', to: 'ap' },
      { from: 'ap', to: 't' },
    ],
  );

export const waitFor = async (cond: () => boolean | Promise<boolean>, ms = 5000) => {
  const start = Date.now();
  while (Date.now() - start < ms) {
    if (await cond()) return;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error('timed out waiting');
};
