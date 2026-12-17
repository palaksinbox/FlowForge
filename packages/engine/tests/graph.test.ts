import { describe, expect, it } from 'vitest';
import { normalizeGraph, toLevels, type Graph } from '../src';

const n = (id: string, type = 'transform', config: any = { template: 'x' }) => ({ id, type, config }) as any;
const g = (nodes: any[], edges: [string, string, string?][] = []): any => ({
  nodes,
  edges: edges.map(([from, to, branch]) => ({ from, to, ...(branch ? { branch } : {}) })),
});

describe('toLevels', () => {
  it('groups a diamond into levels', () => {
    const graph: Graph = g([n('a', 'manual', {}), n('b'), n('c'), n('d')], [['a', 'b'], ['a', 'c'], ['b', 'd'], ['c', 'd']]);
    expect(toLevels(graph)).toEqual([['a'], ['b', 'c'], ['d']]);
  });
  it('rejects cycles, self-loops and duplicate ids', () => {
    expect(() => toLevels(g([n('a'), n('b')], [['a', 'b'], ['b', 'a']]))).toThrow(/cycle/);
    expect(() => toLevels(g([n('a')], [['a', 'a']]))).toThrow(/cycle/);
    expect(() => toLevels(g([n('a'), n('a')]))).toThrow(/duplicate/);
  });
});

describe('normalizeGraph', () => {
  it('accepts a valid graph and fills defaults', () => {
    const out = normalizeGraph(g([n('m', 'manual', {}), n('h', 'http', { url: 'https://example.com' })], [['m', 'h']]));
    expect(out.nodes[1].config).toMatchObject({ method: 'GET', headers: '{}', body: '' });
  });
  it('requires a trigger', () => {
    expect(() => normalizeGraph(g([n('t')]))).toThrow(/trigger/);
  });
  it('rejects bad ids, reserved ids, unknown nodes and duplicate edges', () => {
    expect(() => normalizeGraph(g([n('m', 'manual', {}), n('a.b')]))).toThrow();
    expect(() => normalizeGraph(g([n('m', 'manual', {}), n('trigger')]))).toThrow(/reserved/);
    expect(() => normalizeGraph(g([n('m', 'manual', {})], [['m', 'zzz']]))).toThrow(/unknown/);
    expect(() => normalizeGraph(g([n('m', 'manual', {}), n('t')], [['m', 't'], ['m', 't']]))).toThrow(/duplicate edge/);
  });
  it('rejects edges into a trigger', () => {
    expect(() => normalizeGraph(g([n('m', 'manual', {}), n('t')], [['t', 'm']]))).toThrow(/trigger/);
  });
  it('enforces branch labels only on condition nodes', () => {
    const cond = n('c', 'condition', { left: '1', op: 'eq', right: '1' });
    expect(() => normalizeGraph(g([n('m', 'manual', {}), cond, n('t')], [['m', 'c'], ['c', 't']]))).toThrow(/true or false/);
    expect(() => normalizeGraph(g([n('m', 'manual', {}), n('t')], [['m', 't', 'true']]))).toThrow(/only condition/);
    expect(normalizeGraph(g([n('m', 'manual', {}), cond, n('t')], [['m', 'c'], ['c', 't', 'true']]))).toBeTruthy();
  });
  it('reports invalid node config with the node id', () => {
    expect(() => normalizeGraph(g([n('m', 'manual', {}), n('h', 'http', { url: '' })]))).toThrow(/^h:/);
    expect(() => normalizeGraph(g([n('m', 'manual', {}), n('h', 'http', { url: 'x', headers: '[1]' })]))).toThrow(/JSON object/);
  });
  it('rejects oversized graphs', () => {
    const nodes = Array.from({ length: 101 }, (_, i) => n(`n${i}`, 'manual', {}));
    expect(() => normalizeGraph(g(nodes))).toThrow(/100/);
  });
});
