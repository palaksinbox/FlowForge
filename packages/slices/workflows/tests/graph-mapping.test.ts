import { describe, expect, it } from 'vitest';
import { normalizeGraph, type Graph } from '@flowforge/engine';
import {
  canConnect,
  configErrors,
  fromCanvas,
  nextId,
  nodesNamedIn,
  outputHints,
  summarize,
  toCanvas,
  upstreamOf,
} from '../src/web/editor/graph-mapping';

const graph: Graph = {
  nodes: [
    { id: 'manual1', type: 'manual', config: {} },
    { id: 'cond1', type: 'condition', config: { left: '{{manual1.x}}', op: 'eq', right: '1' } },
    { id: 'a', type: 'transform', config: { template: 'yes' }, pos: { x: 500, y: 20 } },
    { id: 'b', type: 'transform', config: { template: 'no' } },
  ],
  edges: [
    { from: 'manual1', to: 'cond1' },
    { from: 'cond1', to: 'a', branch: 'true' },
    { from: 'cond1', to: 'b', branch: 'false' },
  ],
};

describe('graph <-> canvas mapping', () => {
  it('round-trips nodes, edges, branches and positions into a graph the server accepts', () => {
    const canvas = toCanvas(graph);
    const back = fromCanvas(canvas.nodes, canvas.edges);
    expect(back.edges).toEqual(graph.edges);
    expect(back.nodes.find((n) => n.id === 'a')!.pos).toEqual({ x: 500, y: 20 });
    expect(() => normalizeGraph(back)).not.toThrow();
  });

  it('lays out nodes without a saved position by dependency level', () => {
    const { nodes } = toCanvas(graph);
    const x = (id: string) => nodes.find((n) => n.id === id)!.position.x;
    expect(x('manual1')).toBeLessThan(x('cond1'));
    expect(x('cond1')).toBeLessThan(x('b'));
  });

  it('labels condition edges with their branch', () => {
    const { edges } = toCanvas(graph);
    expect(edges.find((e) => e.target === 'a')).toMatchObject({ sourceHandle: 'true', label: 'true' });
  });
});

describe('editing helpers', () => {
  it('picks the smallest free id per type', () => {
    expect(nextId('http', ['http1', 'http3'])).toBe('http2');
    expect(nextId('llm', [])).toBe('llm1');
  });

  it('finds every upstream node', () => {
    const edges = toCanvas(graph).edges;
    expect(upstreamOf('a', edges).sort()).toEqual(['cond1', 'manual1']);
    expect(upstreamOf('manual1', edges)).toEqual([]);
  });

  it('refuses cycles, edges into triggers, self-loops and duplicates', () => {
    const { nodes, edges } = toCanvas(graph);
    expect(canConnect(nodes, edges, { source: 'a', target: 'cond1' })).toBe(false); // cycle
    expect(canConnect(nodes, edges, { source: 'a', target: 'manual1' })).toBe(false); // into a trigger
    expect(canConnect(nodes, edges, { source: 'a', target: 'a' })).toBe(false);
    expect(canConnect(nodes, edges, { source: 'cond1', target: 'a', sourceHandle: 'true' })).toBe(false); // duplicate
    expect(canConnect(nodes, edges, { source: 'a', target: 'b' })).toBe(true);
  });

  it('summarizes node config in one clipped line', () => {
    expect(summarize('http', { method: 'POST', url: 'https://x.io' })).toBe('POST https://x.io');
    expect(summarize('transform', { template: 'x'.repeat(60) })).toHaveLength(38);
  });

  it('finds node ids named in an error, without partial matches', () => {
    expect(nodesNamedIn('http1: URL is required', ['http1', 'http10', 'http'])).toEqual(['http1']);
    expect(nodesNamedIn('edges from cond-1 must use the true or false output', ['cond-1', 'cond'])).toEqual(['cond-1']);
  });

  it('validates config with the server schema, one message per field', () => {
    expect(configErrors('http', { url: '' }).get('url')).toBe('URL is required');
    expect(configErrors('http', { url: 'https://x', headers: '[1]' }).get('headers')).toMatch(/JSON object/);
    expect(configErrors('transform', { template: 'ok' }).size).toBe(0);
  });

  it('offers template hints for later nodes', () => {
    expect(outputHints('http1', 'http')).toContain('{{http1.status}}');
    expect(outputHints('manual1', 'manual')).toEqual(['{{trigger.<field>}}']);
  });
});
