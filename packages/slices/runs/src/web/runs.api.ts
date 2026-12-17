import { http, openEventStream, type StreamHandlers } from '@flowforge/platform/web';
import type { RunSummary, RunView, StartRunResponse } from '../contract';

export const runsApi = {
  start: (workflowId: string, payload: Record<string, unknown>) => http.post<StartRunResponse>(`/workflows/${workflowId}/runs`, { payload }),
  history: (workflowId: string) => http.get<RunSummary[]>(`/workflows/${workflowId}/runs?limit=30`),
  get: (runId: string) => http.get<RunView>(`/runs/${runId}`),
  cancel: (runId: string) => http.post<{ ok: true }>(`/runs/${runId}/cancel`),
  decide: (runId: string, nodeId: string, approved: boolean) => http.post<{ ok: true }>(`/runs/${runId}/nodes/${nodeId}/decision`, { approved }),
  watch: (runId: string, handlers: StreamHandlers<RunView>) => openEventStream(`/runs/${runId}/events`, handlers),
};
