/**
 * Errors that use cases throw. They describe what went wrong in business terms;
 * the HTTP layer maps each kind to a status code (see http.ts).
 */
export type ErrorKind = 'invalid' | 'unauthorized' | 'not_found' | 'conflict' | 'too_many';

export class AppError extends Error {
  constructor(
    readonly kind: ErrorKind,
    message: string,
  ) {
    super(message);
  }
}

export const invalid = (message: string) => new AppError('invalid', message);
export const unauthorized = (message = 'Sign in to continue.') => new AppError('unauthorized', message);
/** Also used for other users' resources, so a caller cannot tell which ids exist. */
export const notFound = (message = 'Not found.') => new AppError('not_found', message);
export const conflict = (message: string) => new AppError('conflict', message);
export const tooMany = (message: string) => new AppError('too_many', message);
