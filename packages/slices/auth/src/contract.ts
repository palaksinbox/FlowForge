import { z } from 'zod';

/** HTTP shapes shared by the auth controller and the auth web client. */

export const CredentialsSchema = z.object({
  email: z.string().trim().toLowerCase().email('must be a valid email address').max(200),
  password: z.string().min(8, 'must be at least 8 characters').max(200),
});
export type Credentials = z.infer<typeof CredentialsSchema>;

export type SessionUser = { id: string; email: string };

export type SessionResponse = { user: SessionUser | null };
