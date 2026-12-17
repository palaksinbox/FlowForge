import { describe, expect, it } from 'vitest';
import { parseWorkflowSearch } from '../src/routing/search';

describe('workflow screen URL', () => {
  it('reads runs mode, run and node ids', () => {
    expect(parseWorkflowSearch({ mode: 'runs', run: '507f1f77bcf86cd799439011', node: 'http1' })).toEqual({
      mode: 'runs',
      run: '507f1f77bcf86cd799439011',
      node: 'http1',
    });
  });

  it('ignores unknown modes and anything that is not a plain id', () => {
    expect(parseWorkflowSearch({ mode: 'admin', run: { $ne: 1 }, node: '<script>' })).toEqual({ mode: undefined, run: undefined, node: undefined });
  });
});
