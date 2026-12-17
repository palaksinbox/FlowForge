import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import type { RunSummary, RunView } from '../contract';
import { FINISHED_STATUSES } from '../domain/run';
import { runsApi } from './runs.api';

export const runKeys = {
  history: (workflowId: string) => ['runs', 'history', workflowId] as const,
  one: (runId: string) => ['runs', 'one', runId] as const,
};

export const isFinished = (run?: Pick<RunView, 'status'>) => !!run && FINISHED_STATUSES.includes(run.status);

export function useRunHistory(workflowId: string | null) {
  return useQuery({
    queryKey: runKeys.history(workflowId ?? 'none'),
    queryFn: () => runsApi.history(workflowId!),
    enabled: !!workflowId,
    // keep statuses in the list fresh while something is still in progress
    refetchInterval: (q) => (q.state.data?.some((r) => !isFinished(r)) ? 3000 : false),
  });
}

/**
 * A run that updates live. The server pushes changes over Server-Sent Events;
 * if the stream cannot be opened, the query falls back to polling every second.
 */
export function useLiveRun(runId: string | null) {
  const client = useQueryClient();
  const [streamFailed, setStreamFailed] = useState(false);

  const query = useQuery({
    queryKey: runKeys.one(runId ?? 'none'),
    queryFn: () => runsApi.get(runId!),
    enabled: !!runId,
    refetchInterval: (q) => (streamFailed && !isFinished(q.state.data) ? 1000 : false),
  });

  const finished = isFinished(query.data);
  useEffect(() => {
    if (!runId || finished) return;
    setStreamFailed(false);
    return runsApi.watch(runId, {
      onMessage: (run: RunView) => {
        client.setQueryData(runKeys.one(runId), run);
        client.setQueryData<RunSummary[]>(runKeys.history(run.workflowId), (list) =>
          list?.map((r) => (r.id === run.id ? { ...r, status: run.status, error: run.error, finishedAt: run.finishedAt } : r)),
        );
      },
      onDone: () => void client.invalidateQueries({ queryKey: ['runs', 'history'] }),
      onError: () => setStreamFailed(true),
    });
  }, [runId, finished, client]);

  return query;
}

export function useStartRun() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ workflowId, payload }: { workflowId: string; payload: Record<string, unknown> }) => runsApi.start(workflowId, payload),
    onSuccess: (_r, { workflowId }) => client.invalidateQueries({ queryKey: runKeys.history(workflowId) }),
  });
}

export function useCancelRun() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: runsApi.cancel,
    onSuccess: (_r, runId) => client.invalidateQueries({ queryKey: runKeys.one(runId) }),
  });
}

export function useDecide() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ runId, nodeId, approved }: { runId: string; nodeId: string; approved: boolean }) => runsApi.decide(runId, nodeId, approved),
    onSuccess: (_r, { runId }) => client.invalidateQueries({ queryKey: runKeys.one(runId) }),
  });
}
