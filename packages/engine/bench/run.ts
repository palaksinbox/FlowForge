// Engine overhead only (no I/O): a 10-node chain with no-op handlers.
import { executeRun, normalizeGraph, type NodeState } from '../src';

const nodes = [{ id: 'n0', type: 'manual', config: {} }, ...Array.from({ length: 9 }, (_, i) => ({ id: `n${i + 1}`, type: 'transform', config: { template: 'x' } }))];
const edges = nodes.slice(1).map((n, i) => ({ from: `n${i}`, to: n.id }));
const graph = normalizeGraph({ nodes, edges });
const handler = async () => ({ output: { ok: true } });

async function once() {
  const state: Record<string, NodeState> = {};
  const t = performance.now();
  await executeRun({ graph, trigger: {}, nodes: state, handlers: { manual: handler, transform: handler }, save: async () => {}, alive: () => true });
  return performance.now() - t;
}

const WARMUP = 200, N = 2000;
for (let i = 0; i < WARMUP; i++) await once();
const xs: number[] = [];
for (let i = 0; i < N; i++) xs.push(await once());
xs.sort((a, b) => a - b);
const q = (p: number) => xs[Math.ceil(p * xs.length) - 1];
const row = (name: string, v: number) => `${name.padEnd(4)} ${v.toFixed(3)} ms per run (${(v / 10).toFixed(3)} ms per node)`;
console.log(`engine overhead, 10-node chain, ${N} runs after ${WARMUP} warm-up`);
console.log(row('p50', q(0.5))); console.log(row('p95', q(0.95))); console.log(row('p99', q(0.99)));
console.log(`node ${process.version}`);
