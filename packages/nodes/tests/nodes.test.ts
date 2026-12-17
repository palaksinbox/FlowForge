import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { executeRun, NodeError, normalizeGraph, type NodeState } from '@flowforge/engine';
import { assertPublicUrl, buildHandlers, buildHttpHandler, buildLlmHandler, isBlockedIp } from '../src';

const publicResolver = async () => [{ address: '93.184.216.34' }];
const privateResolver = async () => [{ address: '10.0.0.5' }];

describe('SSRF guard (table)', () => {
  const blocked = [
    'http://127.0.0.1/', 'http://localhost/', 'http://10.0.0.5/', 'http://172.16.0.1/', 'http://192.168.1.1/',
    'http://169.254.169.254/latest/meta-data', 'http://[::1]/', 'http://[::ffff:10.0.0.1]/', 'http://2130706433/',
    'http://0.0.0.0/', 'http://100.64.0.1/', 'file:///etc/passwd', 'ftp://example.com/', 'gopher://example.com/', 'not a url',
  ];
  it.each(blocked)('blocks %s', async (u) => {
    await expect(assertPublicUrl(u, new Set(), publicResolver)).rejects.toThrow();
  });
  it('allows a public host and blocks a hostname that resolves to a private address', async () => {
    await expect(assertPublicUrl('https://example.com/x', new Set(), publicResolver)).resolves.toBeInstanceOf(URL);
    await expect(assertPublicUrl('https://rebind.example/x', new Set(), privateResolver)).rejects.toThrow(/private/);
  });
  it('classifies addresses', () => {
    expect(isBlockedIp('8.8.8.8')).toBe(false);
    expect(isBlockedIp('2606:4700:4700::1111')).toBe(false);
    expect(isBlockedIp('fe80::1')).toBe(true);
    expect(isBlockedIp('fd00::1')).toBe(true);
  });
});

describe('http node against a local stub', () => {
  let srv: Server;
  let host: string;
  const calls: string[] = [];
  beforeAll(async () => {
    srv = createServer((req, res) => {
      calls.push(`${req.method} ${req.url}`);
      if (req.url === '/ok') return res.writeHead(200, { 'content-type': 'application/json' }).end('{"a":1}');
      if (req.url === '/missing') return res.writeHead(404).end('nope');
      if (req.url === '/boom') return res.writeHead(503).end('down');
      if (req.url === '/redirect') return res.writeHead(302, { location: 'http://127.0.0.1:1/secret' }).end();
      if (req.url === '/big') return res.writeHead(200).end('x'.repeat(300_000));
      res.writeHead(200).end(req.url);
    });
    await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
    host = `127.0.0.1:${(srv.address() as AddressInfo).port}`;
  });
  afterAll(() => void srv.close());

  const run = (cfg: any) => buildHttpHandler({ allowHosts: new Set([host]) })({ node: {} as any, config: { method: 'GET', headers: '{}', body: '', ...cfg }, ctx: { trigger: { id: 7 } }, signal: new AbortController().signal });

  it('returns parsed JSON and renders templates in the URL', async () => {
    const r: any = await run({ url: `http://${host}/ok` });
    expect(r.output).toMatchObject({ status: 200, ok: true, body: { a: 1 } });
    const t: any = await run({ url: `http://${host}/item/{{trigger.id}}` });
    expect(t.output.body).toBe('/item/7');
  });
  it('returns 4xx as a response, not an error', async () => {
    expect(((await run({ url: `http://${host}/missing` })) as any).output).toMatchObject({ status: 404, ok: false });
  });
  it('throws retryable errors for 5xx', async () => {
    await expect(run({ url: `http://${host}/boom` })).rejects.toMatchObject({ retryable: true });
  });
  it('never follows redirects', async () => {
    const r: any = await run({ url: `http://${host}/redirect` });
    expect(r.output.status).toBe(302);
    expect(r.output.headers.location).toContain('127.0.0.1:1');
    expect(calls.filter((c) => c.includes('secret'))).toEqual([]);
  });
  it('truncates bodies over 200 KB and flags it', async () => {
    const r: any = await run({ url: `http://${host}/big` });
    expect(r.output.truncated).toBe(true);
    expect(String(r.output.body).length).toBeLessThanOrEqual(200 * 1024);
  });
  it('blocks loopback that is not on the allow list, as a non-retryable error', async () => {
    const err: any = await buildHttpHandler()({ node: {} as any, config: { method: 'GET', url: `http://${host}/ok`, headers: '{}' }, ctx: {}, signal: new AbortController().signal }).catch((e) => e);
    expect(err).toBeInstanceOf(NodeError);
    expect(err.retryable).toBe(false);
    expect(err.message).toMatch(/Blocked/);
  });
  it('rejects headers that are not a JSON object', async () => {
    await expect(run({ url: `http://${host}/ok`, headers: '[1]' })).rejects.toThrow(/Headers/);
  });
});

describe('llm node', () => {
  let srv: Server;
  let base: string;
  let seen: any;
  beforeAll(async () => {
    srv = createServer((req, res) => {
      let b = '';
      req.on('data', (c) => (b += c));
      req.on('end', () => {
        seen = { auth: req.headers.authorization, body: JSON.parse(b || '{}') };
        if (req.url?.includes('limited')) return res.writeHead(429).end();
        res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ choices: [{ message: { content: 'hi Ada' } }] }));
      });
    });
    await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
    base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
  });
  afterAll(() => void srv.close());
  const args = (config: any) => ({ node: {} as any, config, ctx: { trigger: { name: 'Ada' } }, signal: new AbortController().signal });

  it('sends the rendered prompt with the key and returns the text', async () => {
    const r: any = await buildLlmHandler({ baseUrl: base, apiKey: 'k', model: 'm' })(args({ prompt: 'Greet {{trigger.name}}', system: 'Be brief' }));
    expect(r.output).toEqual({ text: 'hi Ada' });
    expect(seen.auth).toBe('Bearer k');
    expect(seen.body.messages).toEqual([{ role: 'system', content: 'Be brief' }, { role: 'user', content: 'Greet Ada' }]);
  });
  it('fails the node, not the worker, when unconfigured; 429 is retryable', async () => {
    await expect(buildLlmHandler({ baseUrl: base, apiKey: '', model: '' })(args({ prompt: 'x' }))).rejects.toThrow(/not configured/);
    await expect(buildLlmHandler({ baseUrl: base + '/limited', apiKey: 'k', model: 'm' })(args({ prompt: 'x' }))).rejects.toMatchObject({ retryable: true });
  });
});

describe('basic handlers through the engine', () => {
  const handlers = buildHandlers({ llm: { baseUrl: 'http://x', apiKey: '', model: '' } });
  it('runs manual -> transform -> condition and exposes parsed JSON', async () => {
    const graph = normalizeGraph({
      nodes: [
        { id: 'm', type: 'manual', config: {} },
        { id: 't', type: 'transform', config: { template: '{"n":{{trigger.n}}}' } },
        { id: 'c', type: 'condition', config: { left: '{{t.json.n}}', op: 'gt', right: '3' } },
        { id: 'hi', type: 'transform', config: { template: 'big' } },
        { id: 'lo', type: 'transform', config: { template: 'small' } },
      ],
      edges: [{ from: 'm', to: 't' }, { from: 't', to: 'c' }, { from: 'c', to: 'hi', branch: 'true' }, { from: 'c', to: 'lo', branch: 'false' }],
    });
    const nodes: Record<string, NodeState> = {};
    const out = await executeRun({ graph, trigger: { n: 5 }, nodes, handlers, save: async () => {}, alive: () => true });
    expect(out).toBe('succeeded');
    expect(nodes.hi.status).toBe('succeeded');
    expect(nodes.lo.status).toBe('skipped');
  });
});
