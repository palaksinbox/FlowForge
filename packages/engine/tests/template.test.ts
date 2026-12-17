import { describe, expect, it } from 'vitest';
import { evalCondition, render } from '../src';

describe('render', () => {
  const ctx = { trigger: { name: 'Ada' }, h1: { status: 200, body: { items: ['x', 'y'], a: { b: 1 } } } };
  it('resolves nested paths, arrays and objects', () => {
    expect(render('Hi {{trigger.name}}', ctx)).toBe('Hi Ada');
    expect(render('{{ h1.status }}', ctx)).toBe('200');
    expect(render('{{h1.body.items.1}}', ctx)).toBe('y');
    expect(render('{{h1.body.a}}', ctx)).toBe('{"b":1}');
  });
  it('renders missing values as empty and never reaches prototypes', () => {
    expect(render('[{{nope.x}}]', ctx)).toBe('[]');
    expect(render('[{{trigger.constructor}}]', ctx)).toBe('[]');
    expect(render('[{{trigger.__proto__}}]', ctx)).toBe('[]');
    expect(render('[{{h1.body.items.length}}]', ctx)).toBe('[2]');
  });
});

describe('evalCondition', () => {
  const c = { n: { v: 5 }, t: { s: 'hello world' } };
  it('compares text and numbers', () => {
    expect(evalCondition({ left: '{{n.v}}', op: 'gt', right: '3' }, c)).toBe(true);
    expect(evalCondition({ left: '{{n.v}}', op: 'lte', right: '3' }, c)).toBe(false);
    expect(evalCondition({ left: '{{t.s}}', op: 'contains', right: 'world' }, c)).toBe(true);
    expect(evalCondition({ left: '{{t.s}}', op: 'eq', right: 'hello world' }, c)).toBe(true);
    expect(evalCondition({ left: '{{t.s}}', op: 'neq', right: 'x' }, c)).toBe(true);
  });
  it('treats non-numeric input as false for numeric operators and handles truthy', () => {
    expect(evalCondition({ left: 'abc', op: 'gt', right: '1' }, c)).toBe(false);
    expect(evalCondition({ left: '', op: 'truthy' }, c)).toBe(false);
    expect(evalCondition({ left: 'false', op: 'truthy' }, c)).toBe(false);
    expect(evalCondition({ left: 'yes', op: 'truthy' }, c)).toBe(true);
  });
});
