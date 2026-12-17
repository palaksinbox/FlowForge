import type { RunSummary, RunView } from '../../contract';
import type { Run } from '../../domain/run';

const iso = (d?: Date) => d?.toISOString();

/** What the owner sees. Lease and budget bookkeeping stay internal. */
export function toRunView(run: Run): RunView {
  return {
    id: run.id,
    workflowId: run.workflowId,
    workflowName: run.workflowName,
    graph: run.graph,
    trigger: run.trigger,
    source: run.source,
    status: run.status,
    nodes: run.nodes,
    error: run.error,
    createdAt: run.createdAt.toISOString(),
    startedAt: iso(run.startedAt),
    finishedAt: iso(run.finishedAt),
  };
}

export function toRunSummary(run: Run): RunSummary {
  return {
    id: run.id,
    status: run.status,
    source: run.source,
    error: run.error,
    createdAt: run.createdAt.toISOString(),
    finishedAt: iso(run.finishedAt),
  };
}
