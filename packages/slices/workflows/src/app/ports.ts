import type { Graph } from '@flowforge/engine';
import type { Workflow } from '../domain/workflow';

export type WorkflowChanges = { name?: string; graph?: Graph; updatedAt: Date };

/** Every method is scoped to one user; another user's workflow reads as "not there". */
export interface WorkflowRepository {
  insert(workflow: Omit<Workflow, 'id'>): Promise<Workflow>;
  listByUser(userId: string, limit: number): Promise<Workflow[]>;
  findOwned(userId: string, id: string): Promise<Workflow | null>;
  update(userId: string, id: string, changes: WorkflowChanges): Promise<Workflow | null>;
  remove(userId: string, id: string): Promise<boolean>;
}
