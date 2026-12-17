import type { Handler, NodeType } from '@flowforge/engine';
import { basicHandlers } from './basic';
import { buildHttpHandler } from './http';
import { buildLlmHandler, type LlmConfig } from './llm';

/**
 * What each node type does when it runs. The worker app builds these once and hands them to the runs slice.
 * Pure handlers live in basic.ts; http.ts and llm.ts do network I/O (http.ts behind the SSRF guard).
 */
export type HandlersConfig = {
  llm: LlmConfig;
  /** Comma-separated host:port pairs the HTTP node may reach even though they are private. Local development only. */
  allowHosts?: string;
};

export function buildHandlers(config: HandlersConfig): Record<NodeType, Handler> {
  const allowHosts = new Set(
    (config.allowHosts ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  );
  return { ...basicHandlers, http: buildHttpHandler({ allowHosts }), llm: buildLlmHandler(config.llm) };
}

export { buildHttpHandler } from './http';
export { buildLlmHandler, type LlmConfig } from './llm';
export { assertPublicUrl, isBlockedIp, SsrfError } from './ssrf';
