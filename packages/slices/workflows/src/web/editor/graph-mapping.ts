/**
 * Conversion between the saved Graph and the canvas model (@xyflow/react), plus small graph helpers.
 * Pure functions, covered by tests/graph-mapping.test.ts.
 */
import type { Edge, Node } from '@xyflow/react';
import { CATALOG, toLevels, type Graph, type NodeState, type NodeType } from '@flowforge/engine';

export type CanvasNodeData = {
  type: NodeType;
  label?: string;
  config: Record<string, unknown>;
  /** Run state shown in runs mode. */
  run?: NodeState;
  /** The last save failed because of this node. */
  flagged?: boolean;
};
export type CanvasNode = Node<CanvasNodeData, 'flow'>;

const COLUMN = 290;
const ROW = 130;

/** Saved positions win; otherwise nodes are laid out by dependency level so API-created graphs read left to right. */
export function toCanvas(graph: Graph): { nodes: CanvasNode[]; edges: Edge[] } {
  const auto = autoLayout(graph);
  return {
    nodes: graph.nodes.map((n, i) => ({
      id: n.id,
      type: 'flow' as const,
      position: n.pos ?? auto.get(n.id) ?? { x: 40, y: 60 + i * ROW },
      data: { type: n.type, label: n.label, config: n.config },
    })),
    edges: graph.edges.map((e) => edgeFor(e.from, e.to, e.branch)),
  };
}

function autoLayout(graph: Graph): Map<string, { x: number; y: number }> {
  const positions = new Map<string, { x: number; y: number }>();
  try {
    toLevels(graph).forEach((ids, col) => ids.forEach((id, row) => positions.set(id, { x: 40 + col * COLUMN, y: 60 + row * ROW })));
  } catch {
    // a cycle or bad edge: the caller falls back to a single column
  }
  return positions;
}

export function edgeFor(from: string, to: string, branch?: 'true' | 'false'): Edge {
  return {
    id: `${from}:${branch ?? 'out'}>${to}`,
    source: from,
    target: to,
    type: 'smoothstep',
    ...(branch ? { sourceHandle: branch, label: branch } : {}),
  };
}

export function fromCanvas(nodes: CanvasNode[], edges: Edge[]): Graph {
  return {
    nodes: nodes.map((n) => ({
      id: n.id,
      type: n.data.type,
      ...(n.data.label ? { label: n.data.label } : {}),
      config: n.data.config,
      pos: { x: Math.round(n.position.x), y: Math.round(n.position.y) },
    })),
    edges: edges.map((e) => ({
      from: e.source,
      to: e.target,
      ...(e.sourceHandle === 'true' || e.sourceHandle === 'false' ? { branch: e.sourceHandle } : {}),
    })),
  };
}

/** Smallest unused id such as http1, http2. */
export function nextId(type: NodeType, taken: Iterable<string>): string {
  const used = new Set(taken);
  for (let i = 1; ; i++) {
    if (!used.has(`${type}${i}`)) return `${type}${i}`;
  }
}

/** Every node that can feed `id`, directly or not. */
export function upstreamOf(id: string, edges: { source: string; target: string }[]): string[] {
  const seen = new Set<string>();
  const stack = [id];
  while (stack.length) {
    const current = stack.pop()!;
    for (const e of edges) {
      if (e.target === current && !seen.has(e.source)) {
        seen.add(e.source);
        stack.push(e.source);
      }
    }
  }
  return [...seen];
}

/** True when connecting source -> target keeps the graph valid (no cycle, no edge into a trigger, no duplicate). */
export function canConnect(
  nodes: CanvasNode[],
  edges: Edge[],
  c: { source: string | null; target: string | null; sourceHandle?: string | null },
): boolean {
  if (!c.source || !c.target || c.source === c.target) return false;
  const target = nodes.find((n) => n.id === c.target);
  if (!target || CATALOG[target.data.type].trigger) return false;
  const duplicate = edges.some((e) => e.source === c.source && e.target === c.target && (e.sourceHandle ?? null) === (c.sourceHandle ?? null));
  if (duplicate) return false;
  try {
    toLevels({
      nodes: nodes.map((n) => ({ id: n.id, type: 'transform', config: {} })),
      edges: [...edges, { source: c.source, target: c.target }].map((e) => ({ from: e.source, to: e.target })),
    });
    return true;
  } catch {
    return false; // would create a cycle
  }
}

/** The one-line summary under a node title. */
export function summarize(type: NodeType, config: Record<string, unknown>): string {
  const text = (v: unknown) => String(v ?? '');
  const clip = (s: string) => (s.length > 38 ? `${s.slice(0, 37)}…` : s);
  switch (type) {
    case 'http':
      return clip(`${text(config.method || 'GET')} ${text(config.url)}`.trim());
    case 'transform':
      return clip(text(config.template));
    case 'condition':
      return clip(`${text(config.left)} ${text(config.op)} ${text(config.right)}`.trim());
    case 'llm':
      return clip(text(config.prompt));
    case 'approval':
      return clip(text(config.message));
    case 'webhook':
      return 'POST to the webhook URL';
    case 'manual':
      return 'Press Run';
  }
}

/** Node ids named in an error message ("http1: URL is required"), so the editor can flag them. */
export function nodesNamedIn(message: string, ids: string[]): string[] {
  const escape = (s: string) => s.replace(/[-\\^$*+?.()|[\]{}]/g, '\\$&');
  return ids.filter((id) => new RegExp(`(^|[^\\w-])${escape(id)}([^\\w-]|$)`).test(message));
}

/** First problem in a node's config, per field, using the same schema as the server. */
export function configErrors(type: NodeType, config: Record<string, unknown>): Map<string, string> {
  const spec = CATALOG[type];
  const result = spec.schema.safeParse({ ...spec.defaults, ...config });
  const errors = new Map<string, string>();
  if (!result.success) {
    for (const issue of result.error.issues) {
      const key = String(issue.path[0]);
      if (!errors.has(key)) errors.set(key, issue.message);
    }
  }
  return errors;
}

/** Template hints a node offers to later nodes: {{http1.status}}, ... */
export function outputHints(id: string, type: NodeType): string[] {
  return CATALOG[type].trigger ? ['{{trigger.<field>}}'] : CATALOG[type].outputs.map((o) => `{{${id}.${o}}}`);
}
