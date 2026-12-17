import { Agent, request } from 'undici';
import { NodeError, render, type Handler } from '@flowforge/engine';
import { assertPublicUrl, guardedLookup, SsrfError } from './ssrf';

const MAX_BODY = 200 * 1024;
const FORBIDDEN_HEADERS = new Set(['host', 'content-length', 'connection', 'transfer-encoding', 'upgrade']);

export function buildHttpHandler(opts: { allowHosts?: ReadonlySet<string>; resolve?: Parameters<typeof assertPublicUrl>[2] } = {}): Handler {
  const allow = opts.allowHosts ?? new Set<string>();
  const guarded = new Agent({ connect: { lookup: guardedLookup(opts.resolve) as any } });
  const plain = new Agent(); // only for hosts explicitly allowed for local development

  return async ({ config, ctx, signal }) => {
    const method = String(config.method ?? 'GET');
    let url: URL;
    try {
      url = await assertPublicUrl(render(config.url, ctx), allow, opts.resolve);
    } catch (e: any) {
      throw new NodeError(e.message, false);
    }

    let headers: Record<string, string> = {};
    try {
      const parsed = JSON.parse(render(config.headers || '{}', ctx));
      if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('not an object');
      for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
        if (!FORBIDDEN_HEADERS.has(k.toLowerCase())) headers[k.toLowerCase()] = String(v);
      }
    } catch {
      throw new NodeError('Headers must be a JSON object, for example {"accept":"application/json"}.', false);
    }

    const body = method === 'GET' || method === 'HEAD' ? undefined : render(config.body ?? '', ctx);
    if (body && !headers['content-type'] && /^\s*[{[]/.test(body)) headers['content-type'] = 'application/json';

    try {
      const res = await request(url, {
        method: method as any,
        headers,
        body: body || undefined,
        signal,
        dispatcher: allow.has(url.host) ? plain : guarded,
        headersTimeout: 15_000,
        bodyTimeout: 15_000,
        maxRedirections: 0, // a redirect is returned as a response and never followed
      });

      const chunks: Buffer[] = [];
      let size = 0;
      let truncated = false;
      for await (const c of res.body) {
        size += c.length;
        if (size > MAX_BODY) {
          truncated = true;
          res.body.destroy();
          break;
        }
        chunks.push(c as Buffer);
      }
      const text = Buffer.concat(chunks).toString('utf8');
      let parsed: unknown = text;
      try {
        parsed = JSON.parse(text);
      } catch {
        /* keep text */
      }

      if (res.statusCode === 429 || res.statusCode >= 500) throw new NodeError(`The server answered HTTP ${res.statusCode}.`, true);
      const out: Record<string, string> = {};
      for (const [k, v] of Object.entries(res.headers)) if (k !== 'set-cookie' && v !== undefined) out[k] = Array.isArray(v) ? v.join(', ') : String(v);
      return { output: { status: res.statusCode, ok: res.statusCode >= 200 && res.statusCode < 300, body: parsed, headers: out, ...(truncated ? { truncated: true } : {}) } };
    } catch (e: any) {
      if (e instanceof NodeError) throw e;
      if (e instanceof SsrfError || e?.cause instanceof SsrfError) throw new NodeError((e.cause ?? e).message, false);
      if (signal.aborted) throw new NodeError('The request was cancelled.', false);
      throw new NodeError(`Network error: ${e?.code ?? e?.message ?? 'unknown'}`, true);
    }
  };
}
