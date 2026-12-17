import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const fixture = fileURLToPath(new URL('./fixtures/process-app.ts', import.meta.url));

function launch(mode: 'signal' | 'crash') {
  const child = spawn(process.execPath, ['--import', 'tsx', fixture], { env: { ...process.env, MODE: mode } });
  let out = '';
  child.stdout.on('data', (d) => (out += d));
  child.stderr.on('data', (d) => (out += d));
  const ready = new Promise<void>((resolve) => {
    const check = () => (out.includes('"ready"') ? resolve() : setTimeout(check, 20));
    check();
  });
  const exited = new Promise<number | null>((resolve) => child.on('exit', (code) => resolve(code)));
  return { child, ready, exited, output: () => out };
}

describe('process handlers (real child processes)', () => {
  it('SIGTERM runs shutdown once, even when sent twice, then exits 0', async () => {
    const app = launch('signal');
    await app.ready;
    app.child.kill('SIGTERM');
    app.child.kill('SIGTERM');
    expect(await app.exited).toBe(0);
    expect(app.output()).toContain('"shutdowns":1');
    expect(app.output()).toContain('"signal":"SIGTERM"');
  }, 20_000);

  it('an unhandled rejection is logged with its stack and the process exits 1, so the platform restarts it', async () => {
    const app = launch('crash');
    expect(await app.exited).toBe(1);
    const line = app.output().split('\n').find((l) => l.includes('unhandled promise rejection'))!;
    expect(JSON.parse(line)).toMatchObject({ level: 'error', error: 'boom in a background task' });
    expect(JSON.parse(line).stack).toContain('process-app.ts');
  }, 20_000);
});
