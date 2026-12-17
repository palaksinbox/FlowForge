import type { Graph } from '@flowforge/engine';

export type Workflow = {
  id: string;
  userId: string;
  name: string;
  graph: Graph;
  createdAt: Date;
  updatedAt: Date;
};

/** Most workflows a user can list at once. */
export const LIST_LIMIT = 200;
