import { normalizeGraph, ValidationError, type Graph } from '@flowforge/engine';
import { invalid, notFound } from '@flowforge/platform/server';
import type { WorkflowDetail, WorkflowSummary } from '../contract';
import { LIST_LIMIT, type Workflow } from '../domain/workflow';
import type { WorkflowChanges, WorkflowRepository } from './ports';

const toDetail = (w: Workflow): WorkflowDetail => ({
  id: w.id,
  name: w.name,
  graph: w.graph,
  updatedAt: w.updatedAt.toISOString(),
});

const toSummary = (w: Workflow): WorkflowSummary => ({
  id: w.id,
  name: w.name,
  nodeCount: w.graph.nodes.length,
  updatedAt: w.updatedAt.toISOString(),
});

/** Validates untrusted graph JSON; the message names the failing node, for example "http1: URL is required". */
function validGraph(input: unknown): Graph {
  try {
    return normalizeGraph(input);
  } catch (e) {
    if (e instanceof ValidationError) throw invalid(e.message);
    throw e;
  }
}

export function makeWorkflowUseCases(workflows: WorkflowRepository) {
  return {
    async create(userId: string, input: { name: string; graph: unknown }): Promise<WorkflowDetail> {
      const graph = validGraph(input.graph);
      const now = new Date();
      return toDetail(await workflows.insert({ userId, name: input.name, graph, createdAt: now, updatedAt: now }));
    },

    async list(userId: string): Promise<WorkflowSummary[]> {
      return (await workflows.listByUser(userId, LIST_LIMIT)).map(toSummary);
    },

    async get(userId: string, id: string): Promise<WorkflowDetail> {
      const workflow = await workflows.findOwned(userId, id);
      if (!workflow) throw notFound();
      return toDetail(workflow);
    },

    async update(userId: string, id: string, input: { name?: string; graph?: unknown }): Promise<WorkflowDetail> {
      const changes: WorkflowChanges = { updatedAt: new Date() };
      if (input.name !== undefined) changes.name = input.name;
      if (input.graph !== undefined) changes.graph = validGraph(input.graph);
      const workflow = await workflows.update(userId, id, changes);
      if (!workflow) throw notFound();
      return toDetail(workflow);
    },

    async remove(userId: string, id: string): Promise<void> {
      if (!(await workflows.remove(userId, id))) throw notFound();
    },

    /** For other slices (runs, webhooks), wired in by the app. Returns null instead of throwing. */
    async findOwned(userId: string, id: string) {
      const workflow = await workflows.findOwned(userId, id);
      return workflow && { id: workflow.id, name: workflow.name, graph: workflow.graph };
    },
  };
}

export type WorkflowUseCases = ReturnType<typeof makeWorkflowUseCases>;
