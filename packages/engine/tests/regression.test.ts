import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CATALOG, NODE_TYPES, normalizeGraph } from '../src';

const rootPkg = JSON.parse(readFileSync(new URL('../../../package.json', import.meta.url), 'utf8'));

describe('regression: zod 4 typecheck failure (TS2322 in graph.ts)', () => {
  it('root `npm test` runs typecheck before unit tests, so a type error can never pass CI', () => {
    expect(rootPkg.scripts.test).toMatch(/^npm run typecheck && /);
  });

  it('normalizeGraph returns plain-object configs for every node type, with defaults applied', () => {
    const minimal: Record<string, any> = { http: { url: 'https://x.test' }, transform: { template: 't' }, llm: { prompt: 'p' }, condition: {} };
    for (const type of NODE_TYPES) {
      const nodes: any[] = [{ id: 'm', type: 'manual', config: {} }];
      if (type !== 'manual') nodes.push({ id: 'n', type, config: minimal[type] ?? {} });
      const edges = type === 'manual' || CATALOG[type].trigger ? [] : [{ from: 'm', to: 'n',  }];
      const g = normalizeGraph({ nodes, edges });
      for (const n of g.nodes) {
        expect(typeof n.config).toBe('object');
        expect(Array.isArray(n.config)).toBe(false);
        for (const k of Object.keys(CATALOG[n.type].defaults)) expect(n.config).toHaveProperty(k);
      }
    }
  });
});
