import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Graph } from '@flowforge/engine';
import type { WorkflowDetail } from '../contract';
import { workflowsApi } from './workflows.api';

export const workflowKeys = {
  all: ['workflows'] as const,
  one: (id: string) => ['workflows', id] as const,
};

export function useWorkflowList() {
  return useQuery({ queryKey: workflowKeys.all, queryFn: workflowsApi.list });
}

export function useWorkflow(id: string | null) {
  return useQuery({
    queryKey: workflowKeys.one(id ?? 'new'),
    queryFn: () => workflowsApi.get(id!),
    enabled: !!id,
    staleTime: Infinity, // the editor owns the draft; refetching would fight the user
  });
}

/** Creates the workflow on first save, updates it afterwards. */
export function useSaveWorkflow() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, name, graph }: { id: string | null; name: string; graph: Graph }) =>
      id ? workflowsApi.update(id, name, graph) : workflowsApi.create(name, graph),
    onSuccess: (saved: WorkflowDetail) => {
      client.setQueryData(workflowKeys.one(saved.id), saved);
      void client.invalidateQueries({ queryKey: workflowKeys.all, exact: true });
    },
  });
}

export function useDeleteWorkflow() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: workflowsApi.remove,
    onSuccess: () => client.invalidateQueries({ queryKey: workflowKeys.all, exact: true }),
  });
}
