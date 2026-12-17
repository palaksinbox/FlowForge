import { z } from 'zod';
import { CATALOG } from './catalog';
import { NODE_ID_RE, NODE_TYPES, RESERVED_IDS, type Graph } from './types';

export class ValidationError extends Error {
  statusCode = 400;
}

const GraphShape = z.object({
  nodes: z.array(z.object({
    id: z.string().regex(NODE_ID_RE, 'node ids must start with a letter and use letters, digits, _ or -'),
    type: z.enum(NODE_TYPES),
    label: z.string().max(60).optional(),
    config: z.record(z.string(), z.unknown()).default({}),
    pos: z.object({ x: z.number().finite(), y: z.number().finite() }).optional(),
  })).min(1, 'add at least one node').max(100, 'at most 100 nodes'),
  edges: z.array(z.object({ from: z.string(), to: z.string(), branch: z.enum(['true', 'false']).optional() })).max(300, 'at most 300 edges'),
});

/** Kahn's algorithm, grouped into levels: nodes in one level do not depend on each other. */
export function toLevels(g: Graph): string[][] {
  const ids = new Set(g.nodes.map((n) => n.id));
  if (ids.size !== g.nodes.length) throw new ValidationError('duplicate node id');
  const indeg = new Map<string, number>();
  const adj = new Map<string, string[]>();
  for (const id of ids) {
    indeg.set(id, 0);
    adj.set(id, []);
  }
  for (const e of g.edges) {
    if (!ids.has(e.from) || !ids.has(e.to)) throw new ValidationError(`edge references an unknown node: ${e.from} -> ${e.to}`);
    adj.get(e.from)!.push(e.to);
    indeg.set(e.to, indeg.get(e.to)! + 1);
  }
  let frontier = [...ids].filter((id) => indeg.get(id) === 0);
  const levels: string[][] = [];
  let seen = 0;
  while (frontier.length) {
    levels.push(frontier);
    seen += frontier.length;
    const next: string[] = [];
    for (const id of frontier) {
      for (const t of adj.get(id)!) {
        indeg.set(t, indeg.get(t)! - 1);
        if (indeg.get(t) === 0) next.push(t);
      }
    }
    frontier = next;
  }
  if (seen !== ids.size) throw new ValidationError('the graph has a cycle');
  return levels;
}

const first = (e: z.ZodError) => {
  const i = e.issues[0];
  return `${i.path.join('.') || 'graph'}: ${i.message}`;
};

/** Validates untrusted graph JSON and returns it with every node config parsed and defaulted. */
export function normalizeGraph(input: unknown): Graph {
  const parsed = GraphShape.safeParse(input);
  if (!parsed.success) throw new ValidationError(first(parsed.error));
  const g = parsed.data as Graph;

  const seen = new Set<string>();
  for (const n of g.nodes) {
    if (RESERVED_IDS.includes(n.id)) throw new ValidationError(`"${n.id}" is a reserved node id`);
    if (seen.has(n.id)) throw new ValidationError(`duplicate node id: ${n.id}`);
    seen.add(n.id);
    const spec = CATALOG[n.type];
    const r = spec.schema.safeParse({ ...spec.defaults, ...n.config });
    if (!r.success) throw new ValidationError(`${n.id}: ${first(r.error)}`);
    // Root cause of the zod 4 TS2322: z.ZodType output is `unknown` (zod 3's ZodTypeAny gave `any`).
    // Every catalog schema is a z.object, so the parsed value is a plain record.
    n.config = r.data as Record<string, any>;
  }

  const type = new Map(g.nodes.map((n) => [n.id, n.type]));
  const edgeKeys = new Set<string>();
  for (const e of g.edges) {
    const from = type.get(e.from);
    const to = type.get(e.to);
    if (!from || !to) throw new ValidationError(`edge references an unknown node: ${e.from} -> ${e.to}`);
    const key = `${e.from}>${e.to}>${e.branch ?? ''}`;
    if (edgeKeys.has(key)) throw new ValidationError(`duplicate edge: ${e.from} -> ${e.to}`);
    edgeKeys.add(key);
    if (from === 'condition' && !e.branch) throw new ValidationError(`edges from ${e.from} must use the true or false output`);
    if (from !== 'condition' && e.branch) throw new ValidationError(`only condition nodes have true/false outputs (${e.from})`);
    if (CATALOG[to].trigger) throw new ValidationError(`${e.to} is a trigger and cannot have incoming edges`);
  }
  if (!g.nodes.some((n) => CATALOG[n.type].trigger)) throw new ValidationError('add a trigger node (manual or webhook)');

  toLevels(g);
  return g;
}
