import { NodeError, render, type Handler } from '@flowforge/engine';

export type LlmConfig = { baseUrl: string; apiKey: string; model: string };

/** OpenAI-compatible chat completions. The endpoint is operator configuration, not user input. */
export function buildLlmHandler(cfg: LlmConfig): Handler {
  return async ({ config, ctx, signal }) => {
    if (!cfg.apiKey || !cfg.model) throw new NodeError('The LLM node is not configured. Set LLM_API_KEY and LLM_MODEL on the worker.', false);
    const messages = [
      ...(config.system ? [{ role: 'system', content: render(config.system, ctx) }] : []),
      { role: 'user', content: render(config.prompt, ctx).slice(0, 50_000) },
    ];
    let res: Response;
    try {
      res = await fetch(`${cfg.baseUrl.replace(/\/$/, '')}/chat/completions`, {
        method: 'POST',
        headers: { authorization: `Bearer ${cfg.apiKey}`, 'content-type': 'application/json' },
        body: JSON.stringify({ model: cfg.model, messages }),
        signal,
      });
    } catch (e: any) {
      throw new NodeError(`Could not reach the LLM endpoint: ${e?.cause?.code ?? e?.message ?? 'unknown'}`, !signal.aborted);
    }
    if (res.status === 429 || res.status >= 500) throw new NodeError(`The LLM endpoint answered HTTP ${res.status}.`, true);
    if (!res.ok) throw new NodeError(`The LLM endpoint rejected the request (HTTP ${res.status}).`, false);
    const text = ((await res.json().catch(() => null)) as any)?.choices?.[0]?.message?.content;
    if (typeof text !== 'string') throw new NodeError('The LLM endpoint returned an unexpected response.', false);
    return { output: { text } };
  };
}
