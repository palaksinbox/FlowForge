import { describe, expect, it } from 'vitest';
import { executeRun, normalizeGraph, NodeError, type Handler, type NodeState, type NodeType } from '../src';

const node = (id: string, type: string, config: any = {}) => ({ id, type, config });
const edge = (from: string, to: string, branch?: string) => ({ from, to, ...(branch ? { branch } : {}) });

function setup(nodes: any[], edges: any[], handlers: Partial<Record<NodeType, Handler>>, extra: any = {}) {
  const graph = normalizeGraph({ nodes, edges });
  const state: Record<string, NodeState> = extra.state ?? {};
  const saved: string[] = [];
  const deps = {
    graph, trigger: { name: 'Ada' }, nodes: state, handlers,
    save: async (id: string, s: NodeState) => void saved.push(`${id}:${s.status}`),
    alive: () => true, sleep: async () => {}, backoffMs: 1, ...extra.deps,
  };
  return { deps, state, saved };
}

const pass: Handler = async ({ ctx }) => ({ output: { got: Object.keys(ctx).sort() } });

describe('executeRun', () => {
  it('runs a diamond in order, passes inputs by upstream id, and runs siblings concurrently', async () => {
    let active = 0, peak = 0;
    const slow: Handler = async ({ ctx }) => {
      active++; peak = Math.max(peak, active);
      await new Promise((r) => setTimeout(r, 20));
      active--;
      return { output: { got: Object.keys(ctx).sort() } };
    };
    const { deps, state } = setup(
      [node('m', 'manual'), node('a', 'transform', { template: 'x' }), node('b', 'transform', { template: 'x' }), node('d', 'transform', { template: 'x' })],
      [edge('m', 'a'), edge('m', 'b'), edge('a', 'd'), edge('b', 'd')],
      { manual: pass, transform: slow },
    );
    expect(await executeRun(deps)).toBe('succeeded');
    expect(peak).toBe(2);
    expect((state.d.output as any).got).toEqual(['a', 'b', 'm', 'trigger']);
  });

  it('lets a node read outputs of every succeeded ancestor, not only direct predecessors (regression I-3)', async () => {
    const seen: Record<string, unknown> = {};
    const { deps } = setup(
      [node('m', 'manual'), node('a', 'transform', { template: 'x' }), node('b', 'transform', { template: 'x' }), node('c', 'transform', { template: 'x' })],
      [edge('m', 'a'), edge('a', 'b'), edge('b', 'c')],
      {
        manual: async () => ({ output: { from: 'm' } }),
        transform: async ({ node: n, ctx }) => {
          if (n.id === 'c') Object.assign(seen, ctx);
          return { output: { from: n.id } };
        },
      },
    );
    expect(await executeRun(deps)).toBe('succeeded');
    expect(Object.keys(seen).sort()).toEqual(['a', 'b', 'm', 'trigger']); // m and a are not adjacent to c
  });

  it('retries retryable errors up to the node limit and records attempts', async () => {
    let calls = 0;
    const flaky: Handler = async () => { if (++calls < 3) throw new NodeError('boom', true); return { output: { ok: true } }; };
    const { deps, state } = setup([node('m', 'manual'), node('h', 'http', { url: 'http://x' })], [edge('m', 'h')], { manual: pass, http: flaky });
    expect(await executeRun(deps)).toBe('succeeded');
    expect(state.h.attempts).toBe(3);
  });

  it('does not retry non-retryable errors or nodes with a single attempt', async () => {
    let calls = 0;
    const bad: Handler = async () => { calls++; throw new NodeError('nope', false); };
    const a = setup([node('m', 'manual'), node('h', 'http', { url: 'http://x' })], [edge('m', 'h')], { manual: pass, http: bad });
    expect(await executeRun(a.deps)).toBe('failed');
    expect(calls).toBe(1);

    calls = 0;
    const post = setup([node('m', 'manual'), node('h', 'http', { url: 'http://x', method: 'POST' })], [edge('m', 'h')], {
      manual: pass,
      http: async () => { calls++; throw new NodeError('flaky', true); },
    });
    expect(await executeRun(post.deps)).toBe('failed');
    expect(calls).toBe(1); // POST is not safe to repeat
  });

  it('fails the run, lets siblings in the level finish, and does not start downstream nodes', async () => {
    const { deps, state } = setup(
      [node('m', 'manual'), node('a', 'transform', { template: 'x' }), node('b', 'http', { url: 'http://x' }), node('z', 'transform', { template: 'x' })],
      [edge('m', 'a'), edge('m', 'b'), edge('b', 'z')],
      { manual: pass, transform: pass, http: async () => { throw new NodeError('down'); } },
    );
    expect(await executeRun(deps)).toBe('failed');
    expect(state.a.status).toBe('succeeded');
    expect(state.b.status).toBe('failed');
    expect(state.b.error).toBe('down');
    expect(state.z).toBeUndefined();
  });

  it('takes the true branch, skips the false branch and everything only reachable from it', async () => {
    const { deps, state } = setup(
      [
        node('m', 'manual'), node('c', 'condition', { left: '1', op: 'eq', right: '1' }),
        node('yes', 'transform', { template: 'x' }), node('no', 'transform', { template: 'x' }),
        node('after_no', 'transform', { template: 'x' }), node('join', 'transform', { template: 'x' }),
      ],
      [edge('m', 'c'), edge('c', 'yes', 'true'), edge('c', 'no', 'false'), edge('no', 'after_no'), edge('yes', 'join'), edge('after_no', 'join')],
      { manual: pass, condition: async () => ({ output: { result: true } }), transform: pass },
    );
    expect(await executeRun(deps)).toBe('succeeded');
    expect(state.yes.status).toBe('succeeded');
    expect(state.no.status).toBe('skipped');
    expect(state.after_no.status).toBe('skipped');
    expect(state.join.status).toBe('succeeded'); // join runs when any incoming edge is live
    expect((state.join.output as any).got).toEqual(['c', 'm', 'trigger', 'yes']); // skipped branch nodes are not readable
  });

  it('pauses at an approval node and resumes without re-running finished nodes', async () => {
    const calls: Record<string, number> = {};
    const count = (name: string): Handler => async () => { calls[name] = (calls[name] ?? 0) + 1; return { output: { name } }; };
    const { deps, state } = setup(
      [node('m', 'manual'), node('ap', 'approval'), node('t', 'transform', { template: 'x' })],
      [edge('m', 'ap'), edge('ap', 't')],
      { manual: count('manual'), approval: async () => { calls.approval = (calls.approval ?? 0) + 1; return { wait: { output: { message: 'ok?' } } }; }, transform: count('transform') },
    );
    expect(await executeRun(deps)).toBe('waiting');
    expect(state.ap.status).toBe('waiting');
    expect(state.t).toBeUndefined();

    state.ap.status = 'succeeded'; // what the API does on approve
    state.ap.output = { message: 'ok?', approved: true };

    expect(await executeRun(deps)).toBe('succeeded');
    expect(calls).toEqual({ manual: 1, approval: 1, transform: 1 });
  });

  it('times out a handler that never settles', async () => {
    const { deps, state } = setup([node('m', 'manual'), node('t', 'transform', { template: 'x' })], [edge('m', 't')],
      { manual: pass, transform: () => new Promise(() => {}) }, { deps: { timeoutMs: 20 } });
    expect(await executeRun(deps)).toBe('failed');
    expect(state.t.error).toMatch(/timed out/);
  });

  it('stops with aborted when the lease is lost', async () => {
    let alive = true;
    const { deps } = setup([node('m', 'manual'), node('t', 'transform', { template: 'x' })], [edge('m', 't')],
      { manual: async () => { alive = false; return { output: {} }; }, transform: pass }, { deps: { alive: () => alive } });
    expect(await executeRun(deps)).toBe('aborted');
  });

  it('caps oversized outputs', async () => {
    const { deps, state } = setup([node('m', 'manual')], [], { manual: async () => ({ output: { big: 'x'.repeat(200_000) } }) });
    await executeRun(deps);
    expect((state.m.output as any).truncated).toBe(true);
  });
});
