import { http } from '@flowforge/platform/web';
import type { WebhookInfo } from '../contract';

export const webhooksApi = {
  get: (workflowId: string) => http.get<WebhookInfo>(`/workflows/${workflowId}/webhook`),
  rotate: (workflowId: string) => http.post<WebhookInfo>(`/workflows/${workflowId}/webhook/rotate`),
};
