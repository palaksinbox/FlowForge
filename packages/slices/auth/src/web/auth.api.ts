import { http } from '@flowforge/platform/web';
import type { Credentials, SessionResponse, SessionUser } from '../contract';

export const authApi = {
  /** The signed-in user, or null when there is no valid session. */
  me: async (): Promise<SessionUser | null> => (await http.get<SessionResponse>('/auth/session')).user,
  signIn: (c: Credentials) => http.post<SessionUser>('/auth/login', c),
  register: (c: Credentials) => http.post<SessionUser>('/auth/register', c),
  signOut: () => http.post<void>('/auth/logout'),
};
