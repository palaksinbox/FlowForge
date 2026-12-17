import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Credentials } from '../contract';
import { authApi } from './auth.api';

export const sessionKey = ['session'] as const;

export function useSession() {
  return useQuery({ queryKey: sessionKey, queryFn: authApi.me, staleTime: 5 * 60_000, retry: false });
}

export function useSignIn(mode: 'signIn' | 'register') {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (c: Credentials) => (mode === 'signIn' ? authApi.signIn(c) : authApi.register(c)),
    onSuccess: (user) => client.setQueryData(sessionKey, user),
  });
}

export function useSignOut() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: authApi.signOut,
    onSettled: () => {
      client.clear();
      client.setQueryData(sessionKey, null);
    },
  });
}
