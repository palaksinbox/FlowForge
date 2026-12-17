import { CATALOG } from './catalog';
import { toLevels } from './graph';
import type { Graph, NodeDef, NodeState, NodeType } from './types';

/** Throw this from a handler. `retryable` decides whether the engine may run the node again. */
export class NodeError extends Error {
  constructor(
    message: string,
    readonly retryable = false,
  ) {
    super(message);
  }
}

export type HandlerArgs = { node: NodeDef; config: any; ctx: Record<string, unknown>; signal: AbortSignal };
export type HandlerResult = { output: unknown } | { wait: { output?: unknown } };
export type Handler = (a: HandlerArgs) => Promise<HandlerResult>;
export type Outcome = 'succeeded' | 'failed' | 'waiting' | 'aborted';

export type ExecDeps = {
  graph: Graph;
  /** The run payload. Every node can read it as {{trigger...}}. */
  trigger: unknown;
  /** Persisted per-node state, mutated in place. Finished nodes are skipped, which is how a run resumes. */
  nodes: Record<string, NodeState>;
  handlers: Partial<Record<NodeType, Handler>>;
  save: (id: string, state: NodeState) => Promise<void>;
  /** Return false once this executor lost its lease or the run was cancelled. */
  alive: () => boolean;
  timeoutMs?: number;
  backoffMs?: number;
  sleep?: (ms: number) => Promise<void>;
};

const hasOwn = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);
const iso = () => new Date().toISOString();
const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Keeps a single node output from bloating the run document. */
export function capOutput(o: unknown, max = 100_000): unknown {
  let s: string;
  try {
    s = JSON.stringify(o) ?? '';
  } catch {
    return { truncated: true, preview: String(o).slice(0, 2000) };
  }
  return s.length <= max ? o : { truncated: true, preview: s.slice(0, 2000) };
}

async function callHandler(h: Handler, args: Omit<HandlerArgs, 'signal'>, ms: number) {
  const ac = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      ac.abort();
      reject(new NodeError(`timed out after ${ms} ms`, false));
    }, ms);
  });
  try {
    return await Promise.race([h({ ...args, signal: ac.signal }), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Runs the graph level by level; nodes in a level run in parallel.
 * - A node runs when at least one incoming edge is live (source succeeded and, for condition edges, the branch matches).
 * - A node with incoming edges but none live is skipped, which propagates down the unused branch.
 * - A waiting node (approval) pauses the run after its level; call again later to resume.
 * - Succeeded or skipped nodes are not run again, so a crashed run resumes where it stopped.
 */
export async function executeRun(d: ExecDeps): Promise<Outcome> {
  const levels = toLevels(d.graph);
  const byId = new Map(d.graph.nodes.map((n) => [n.id, n]));
  const timeoutMs = d.timeoutMs ?? 20_000;
  const backoffMs = d.backoffMs ?? 400;
  const sleep = d.sleep ?? defaultSleep;

  // A node may read the output of every succeeded ancestor, not only its direct predecessors (the editor promises this).
  const parents = new Map<string, string[]>(d.graph.nodes.map((n) => [n.id, []]));
  for (const e of d.graph.edges) parents.get(e.to)!.push(e.from);
  const ancestors = new Map<string, string[]>();
  for (const level of levels) {
    for (const id of level) {
      const set = new Set<string>();
      for (const p of parents.get(id)!) {
        set.add(p);
        for (const a of ancestors.get(p)!) set.add(a);
      }
      ancestors.set(id, [...set]);
    }
  }

  const stateOf = (id: string): NodeState => (hasOwn(d.nodes, id) ? d.nodes[id] : (d.nodes[id] = { status: 'pending', attempts: 0 }));
  const edgeLive = (e: { from: string; branch?: string }) => {
    if (!hasOwn(d.nodes, e.from)) return false;
    const src = d.nodes[e.from];
    if (src.status !== 'succeeded') return false;
    if (!e.branch) return true;
    return (src.output as any)?.result === (e.branch === 'true');
  };

  async function runNode(id: string): Promise<'ok' | 'failed' | 'waiting' | 'aborted'> {
    const node = byId.get(id)!;
    const st = stateOf(id);
    if (st.status === 'succeeded' || st.status === 'skipped') return 'ok';
    if (!d.alive()) return 'aborted';

    const incoming = d.graph.edges.filter((e) => e.to === id);
    const live = incoming.filter(edgeLive);
    if (incoming.length > 0 && live.length === 0) {
      Object.assign(st, { status: 'skipped', finishedAt: iso() });
      await d.save(id, st);
      return 'ok';
    }

    const ctx: Record<string, unknown> = { trigger: d.trigger };
    for (const a of ancestors.get(id)!) {
      const src = hasOwn(d.nodes, a) ? d.nodes[a] : undefined;
      if (src?.status === 'succeeded') ctx[a] = src.output;
    }

    const handler = d.handlers[node.type];
    if (!handler) {
      Object.assign(st, { status: 'failed', error: `no handler for node type ${node.type}`, finishedAt: iso() });
      await d.save(id, st);
      return 'failed';
    }

    const max = CATALOG[node.type].attempts(node.config);
    const t0 = Date.now();
    Object.assign(st, { status: 'running', error: undefined, startedAt: iso(), finishedAt: undefined, attempts: 0 });
    await d.save(id, st);

    for (;;) {
      st.attempts++;
      try {
        const r = await callHandler(handler, { node, config: node.config, ctx }, timeoutMs);
        st.ms = Date.now() - t0;
        if ('wait' in r) {
          Object.assign(st, { status: 'waiting', output: capOutput(r.wait.output) });
          await d.save(id, st);
          return 'waiting';
        }
        Object.assign(st, { status: 'succeeded', output: capOutput(r.output), finishedAt: iso() });
        await d.save(id, st);
        return 'ok';
      } catch (e: any) {
        if (!d.alive()) return 'aborted';
        if (st.attempts < max && e instanceof NodeError && e.retryable) {
          await sleep(backoffMs * 2 ** (st.attempts - 1) + Math.random() * backoffMs * 0.25);
          if (!d.alive()) return 'aborted';
          continue;
        }
        st.ms = Date.now() - t0;
        Object.assign(st, { status: 'failed', error: String(e?.message ?? e).slice(0, 500), finishedAt: iso() });
        await d.save(id, st);
        return 'failed';
      }
    }
  }

  for (const level of levels) {
    if (!d.alive()) return 'aborted';
    const results = await Promise.all(level.map(runNode));
    if (results.includes('aborted')) return 'aborted';
    if (results.includes('failed')) return 'failed';
    if (results.includes('waiting')) return 'waiting';
  }
  return 'succeeded';
}
