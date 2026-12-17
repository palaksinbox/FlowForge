import { z } from 'zod';
import type { Graph } from '@flowforge/engine';

/** HTTP shapes shared by the workflows controller and the workflows web client. */

const Name = z.string().trim().min(1, 'is required').max(80, 'must be at most 80 characters');

/** The graph is validated by the engine (normalizeGraph), which names the failing node. */
export const CreateWorkflowSchema = z.object({ name: Name, graph: z.unknown() });
export const UpdateWorkflowSchema = z.object({ name: Name.optional(), graph: z.unknown().optional() });

export type WorkflowSummary = { id: string; name: string; nodeCount: number; updatedAt: string };
export type WorkflowDetail = { id: string; name: string; graph: Graph; updatedAt: string };
