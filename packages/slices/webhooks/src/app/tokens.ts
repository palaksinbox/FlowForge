import { randomBytes, timingSafeEqual } from 'node:crypto';

/** 32 random bytes as hex. */
export const newToken = () => randomBytes(32).toString('hex');

/** Constant-time comparison, so response timing does not reveal how much of a guess was right. */
export function tokensMatch(expected: string, given: string): boolean {
  const a = Buffer.from(expected);
  const b = Buffer.from(given);
  return a.length === b.length && timingSafeEqual(a, b);
}
