import { describe, expect, it } from 'vitest';
import { remainingMs, timeLimitError, usedMs } from '../src/domain/budget';

const MIN = 60_000;
const at = (minutes: number) => new Date(Date.UTC(2026, 0, 1, 0, minutes));

describe('run time budget', () => {
  it('counts the segment that is executing now', () => {
    const run = { startedAt: at(0), activeMs: 0, segmentStartedAt: at(0) };
    expect(usedMs(run, at(3))).toBe(3 * MIN);
    expect(remainingMs(run, 10 * MIN, at(3))).toBe(7 * MIN);
  });

  it('regression: time spent waiting for an approval does not use up the budget', () => {
    // Ran 2 minutes, then waited 3 days for a manager, then was approved and claimed again just now.
    const now = at(3 * 24 * 60);
    const resumed = { startedAt: at(0), activeMs: 2 * MIN, segmentStartedAt: now };
    expect(usedMs(resumed, now)).toBe(2 * MIN);
    expect(remainingMs(resumed, 10 * MIN, now)).toBe(8 * MIN);
  });

  it('keeps counting a segment interrupted by a worker crash (the segment start survives the crash)', () => {
    const run = { startedAt: at(0), activeMs: 1 * MIN, segmentStartedAt: at(5) };
    expect(usedMs(run, at(9))).toBe(5 * MIN);
  });

  it('never goes below zero', () => {
    expect(remainingMs({ activeMs: 20 * MIN, segmentStartedAt: at(0) }, 10 * MIN, at(1))).toBe(0);
  });
});

describe('time limit message', () => {
  it('reads naturally', () => {
    expect(timeLimitError(600_000)).toBe('The run exceeded its 10 minute limit.');
    expect(timeLimitError(60_000)).toBe('The run exceeded its 1 minute limit.');
    expect(timeLimitError(1000)).toBe('The run exceeded its 1 second limit.');
    expect(timeLimitError(90_000)).toBe('The run exceeded its 90 second limit.');
  });
});
