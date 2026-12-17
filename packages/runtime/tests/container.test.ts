/**
 * Regression: containers started the app through `npx tsx`, so npm was process 1. On `docker stop`
 * (and every Render deploy) npm received SIGTERM and exited, killing the app before its graceful
 * shutdown ran: the worker never drained and its runs stayed locked until their leases expired.
 * Every container must start Node directly, so the signal reaches FlowForge's handlers.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const dockerfile = readFileSync(new URL('../../../Dockerfile', import.meta.url), 'utf8');
const commands = [...dockerfile.matchAll(/^CMD\s+(\[.*\])\s*$/gm)].map((m) => JSON.parse(m[1]) as string[]);

describe('container start commands', () => {
  it('finds the api, worker and single-service commands', () => {
    expect(commands.length).toBe(3);
  });

  it.each(commands.map((c) => [c.join(' ')]))('%s runs node directly (no npm, npx or shell in between)', (line) => {
    const argv = line.split(' ');
    expect(argv[0]).toBe('node');
    expect(argv).not.toContain('npx');
    expect(argv).not.toContain('npm');
    expect(argv.slice(1, 3)).toEqual(['--import', 'tsx']); // the launcher process.test.ts proves receives SIGTERM
  });
});
