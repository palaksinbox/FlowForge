import type { WorkflowRepository } from '../app/ports';
import type { Workflow } from '../domain/workflow';

/** In-memory workflows, for tests and `npm run dev:memory`. Lost on restart. */
export function memoryWorkflowRepository(): WorkflowRepository {
  const rows: Workflow[] = [];
  let seq = 0;
  const find = (userId: string, id: string) => rows.find((w) => w.userId === userId && w.id === id);

  return {
    async insert(workflow) {
      const row = { ...structuredClone(workflow), id: (++seq).toString(16).padStart(24, '0') };
      rows.push(row);
      return structuredClone(row);
    },
    async listByUser(userId, limit) {
      return rows
        .filter((w) => w.userId === userId)
        .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())
        .slice(0, limit)
        .map((w) => structuredClone(w));
    },
    async findOwned(userId, id) {
      const row = find(userId, id);
      return row ? structuredClone(row) : null;
    },
    async update(userId, id, changes) {
      const row = find(userId, id);
      if (!row) return null;
      Object.assign(row, structuredClone(changes));
      return structuredClone(row);
    },
    async remove(userId, id) {
      const i = rows.findIndex((w) => w.userId === userId && w.id === id);
      if (i < 0) return false;
      rows.splice(i, 1);
      return true;
    },
  };
}
