const hasOwn = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);

/** Walks a dotted path through plain data. Only own properties are readable, so prototypes are unreachable. */
export function lookup(ctx: unknown, path: string): unknown {
  let v: any = ctx;
  for (const k of path.split('.')) {
    if (v === null || typeof v !== 'object' || !hasOwn(v, k)) return undefined;
    v = v[k];
  }
  return v;
}

const str = (v: unknown) => (v === undefined || v === null ? '' : typeof v === 'string' ? v : JSON.stringify(v));

/** Replaces {{path}} with values from ctx. No code is ever evaluated. */
export function render(tpl: string, ctx: Record<string, unknown>): string {
  return String(tpl ?? '').replace(/\{\{\s*([\w.-]+)\s*\}\}/g, (_m, path: string) => str(lookup(ctx, path)));
}

export type Op = 'eq' | 'neq' | 'gt' | 'gte' | 'lt' | 'lte' | 'contains' | 'truthy';

export function evalCondition(c: { left: string; op: Op; right?: string }, ctx: Record<string, unknown>): boolean {
  const l = render(c.left, ctx).trim();
  const r = render(c.right ?? '', ctx).trim();
  switch (c.op) {
    case 'eq': return l === r;
    case 'neq': return l !== r;
    case 'contains': return l.includes(r);
    case 'truthy': return l !== '' && !['false', '0', 'null', 'undefined'].includes(l.toLowerCase());
    default: {
      const a = Number(l);
      const b = Number(r);
      if (l === '' || r === '' || Number.isNaN(a) || Number.isNaN(b)) return false;
      return c.op === 'gt' ? a > b : c.op === 'gte' ? a >= b : c.op === 'lt' ? a < b : a <= b;
    }
  }
}
