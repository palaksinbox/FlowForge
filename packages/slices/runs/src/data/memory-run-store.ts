import type { NodeState } from '@flowforge/engine';
import type { NewRun, RunQueue, RunRepository } from '../app/ports';
import { ACTIVE_STATUSES, type Run } from '../domain/run';

type Stored = Run & { lease?: { owner: string; until: number } };

/**
 * In-memory run store with the same rules as the MongoDB one: user scoping, claim of queued or
 * expired runs, and writes fenced by the lease owner. Used by tests and by `npm run dev:memory`.
 * Single process only, and everything is lost on restart.
 */
export function memoryRunStore(now: () => number = Date.now) {
  const rows = new Map<string, Stored>();
  let seq = 0;
  const clone = <T>(v: T): T => structuredClone(v);
  const owned = (userId: string, id: string) => {
    const r = rows.get(id);
    return r && r.userId === userId ? r : undefined;
  };
  const leased = (id: string, owner: string) => {
    const r = rows.get(id);
    return r && r.lease?.owner === owner ? r : undefined;
  };
  const strip = ({ lease: _l, ...run }: Stored): Run => clone(run);

  const store: RunRepository & RunQueue & { rows: Map<string, Stored> } = {
    rows,

    async insert(run: NewRun) {
      const id = String(++seq).padStart(24, '0');
      rows.set(id, { ...clone(run), id });
      return id;
    },
    async countActive(userId) {
      return [...rows.values()].filter((r) => r.userId === userId && ACTIVE_STATUSES.includes(r.status)).length;
    },
    async findOwned(userId, id) {
      const r = owned(userId, id);
      return r ? strip(r) : null;
    },
    async listByWorkflow(userId, workflowId, limit) {
      return [...rows.values()]
        .filter((r) => r.userId === userId && r.workflowId === workflowId)
        .reverse()
        .slice(0, limit)
        .map(strip);
    },
    async cancelIfUnclaimed(userId, id) {
      const r = owned(userId, id);
      if (!r || !['queued', 'waiting'].includes(r.status) || r.lease) return false;
      Object.assign(r, { status: 'cancelled', finishedAt: new Date(now()) });
      return true;
    },
    async requestCancel(userId, id) {
      const r = owned(userId, id);
      if (!r || r.status !== 'running') return false;
      r.cancelRequested = true;
      return true;
    },
    async approve(userId, id, nodeId, output) {
      const r = owned(userId, id);
      if (!r || r.status !== 'waiting' || r.nodes[nodeId]?.status !== 'waiting') return false;
      r.status = 'queued';
      Object.assign(r.nodes[nodeId], { status: 'succeeded', output, finishedAt: new Date(now()).toISOString() });
      return true;
    },
    async reject(userId, id, nodeId) {
      const r = owned(userId, id);
      if (!r || r.status !== 'waiting' || r.nodes[nodeId]?.status !== 'waiting') return false;
      Object.assign(r, { status: 'failed', error: `${nodeId}: rejected`, finishedAt: new Date(now()) });
      Object.assign(r.nodes[nodeId], { status: 'failed', error: 'rejected' });
      return true;
    },

    async claim(owner, leaseMs) {
      const t = now();
      const candidates = [...rows.values()]
        .filter((r) => ['queued', 'running'].includes(r.status) && (!r.lease || r.lease.until < t))
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
      const r = candidates[0];
      if (!r) return null;
      r.status = 'running';
      r.lease = { owner, until: t + leaseMs };
      r.startedAt ??= new Date(t);
      r.segmentStartedAt ??= new Date(t);
      return strip(r);
    },
    async heartbeat(id, owner, leaseMs) {
      const r = leased(id, owner);
      if (!r) return null;
      r.lease!.until = now() + leaseMs;
      return { cancelRequested: r.cancelRequested };
    },
    async saveNode(id, owner, nodeId, state: NodeState) {
      const r = leased(id, owner);
      if (!r) return false;
      r.nodes[nodeId] = clone(state);
      return true;
    },
    async finish(id, owner, { status, activeMs, error }) {
      const r = leased(id, owner);
      if (!r) return;
      Object.assign(r, { status, activeMs });
      if (status !== 'waiting') r.finishedAt = new Date(now());
      if (error) r.error = error;
      delete r.lease;
      delete r.segmentStartedAt;
    },
    async release(id, owner, activeMs) {
      const r = leased(id, owner);
      if (!r) return;
      r.activeMs = activeMs;
      delete r.lease;
      delete r.segmentStartedAt;
    },
  };
  return store;
}
