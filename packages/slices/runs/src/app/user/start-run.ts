import { notFound, tooMany } from '@flowforge/platform/server';
import type { RunSource } from '../../domain/run';
import type { RunRepository, WorkflowReader } from '../ports';

export type StartRunDeps = { runs: RunRepository; workflows: WorkflowReader; maxActiveRuns: number };

export type StartRunCommand = {
  userId: string;
  workflowId: string;
  trigger: Record<string, unknown>;
  source: RunSource;
};

/** Queues a run holding a snapshot of the workflow's graph. Returns the run id. */
export function makeStartRun({ runs, workflows, maxActiveRuns }: StartRunDeps) {
  return async function startRun(cmd: StartRunCommand): Promise<string> {
    const workflow = await workflows.findOwned(cmd.userId, cmd.workflowId);
    if (!workflow) throw notFound();

    if ((await runs.countActive(cmd.userId)) >= maxActiveRuns) {
      throw tooMany(`You already have ${maxActiveRuns} runs in progress. Wait for one to finish or cancel it.`);
    }

    return runs.insert({
      userId: cmd.userId,
      workflowId: workflow.id,
      workflowName: workflow.name,
      graph: workflow.graph,
      trigger: cmd.trigger,
      source: cmd.source,
      status: 'queued',
      nodes: {},
      cancelRequested: false,
      createdAt: new Date(),
      activeMs: 0,
    });
  };
}

export type StartRun = ReturnType<typeof makeStartRun>;
