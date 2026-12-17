export type User = {
  id: string;
  email: string;
  passwordHash: string;
  createdAt: Date;
};

export const INVALID_LOGIN = 'Email or password is wrong.';
export const EMAIL_TAKEN = 'That email is already registered. Sign in instead.';
