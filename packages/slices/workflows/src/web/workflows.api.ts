import type { Graph } from '@flowforge/engine';
import { http } from '@flowforge/platform/web';
import type { WorkflowDetail, WorkflowSummary } from '../contract';

export const workflowsApi = {
  list: () => http.get<WorkflowSummary[]>('/workflows'),
  get: (id: string) => http.get<WorkflowDetail>(`/workflows/${id}`),
  create: (name: string, graph: Graph) => http.post<WorkflowDetail>('/workflows', { name, graph }),
  update: (id: string, name: string, graph: Graph) => http.put<WorkflowDetail>(`/workflows/${id}`, { name, graph }),
  remove: (id: string) => http.delete(`/workflows/${id}`),
};
