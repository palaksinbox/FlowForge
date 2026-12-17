import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { webhooksApi } from './webhooks.api';

const key = (workflowId: string) => ['webhook', workflowId] as const;

export function useWebhook(workflowId: string | null) {
  return useQuery({ queryKey: key(workflowId ?? 'none'), queryFn: () => webhooksApi.get(workflowId!), enabled: !!workflowId });
}

export function useRotateWebhook(workflowId: string | null) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => webhooksApi.rotate(workflowId!),
    onSuccess: (info) => client.setQueryData(key(workflowId!), info),
  });
}
