import type { Run } from './run';

type BudgetFields = Pick<Run, 'activeMs' | 'segmentStartedAt'>;

/**
 * Execution time the run has used so far: earlier segments plus the one executing now.
 * Time spent paused at an approval is not counted, so a decision days later still resumes the run.
 */
export function usedMs(run: BudgetFields, now: Date): number {
  const current = run.segmentStartedAt ? now.getTime() - run.segmentStartedAt.getTime() : 0;
  return (run.activeMs ?? 0) + Math.max(0, current);
}

/** How long the run may keep executing before it fails with "exceeded the time limit". */
export function remainingMs(run: BudgetFields, limitMs: number, now: Date): number {
  return Math.max(0, limitMs - usedMs(run, now));
}

/** "10 minute", "1 second": the limit as people read it. */
export function describeLimit(limitMs: number): string {
  const unit = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
  if (limitMs >= 60_000 && limitMs % 60_000 === 0) return unit(limitMs / 60_000, 'minute');
  return unit(Math.round(limitMs / 1000), 'second');
}

export const timeLimitError = (limitMs: number) => `The run exceeded its ${describeLimit(limitMs).replace(/s$/, '')} limit.`;
