export const NODE_TYPES = ['manual', 'webhook', 'http', 'transform', 'llm', 'condition', 'approval'] as const;
export type NodeType = (typeof NODE_TYPES)[number];

/** Node ids are used as Mongo field names and template keys, so keep them strict. */
export const NODE_ID_RE = /^[a-zA-Z][\w-]{0,31}$/;
export const RESERVED_IDS = ['trigger', 'constructor', 'prototype', 'hasOwnProperty', 'toString', 'valueOf'];

export type Branch = 'true' | 'false';
export type NodeDef = {
  id: string;
  type: NodeType;
  label?: string;
  config: Record<string, any>;
  pos?: { x: number; y: number };
};
export type EdgeDef = { from: string; to: string; branch?: Branch };
export type Graph = { nodes: NodeDef[]; edges: EdgeDef[] };

export type NodeStatus = 'pending' | 'running' | 'succeeded' | 'failed' | 'skipped' | 'waiting';
export type RunStatus = 'queued' | 'running' | 'waiting' | 'succeeded' | 'failed' | 'cancelled';
export const TERMINAL: RunStatus[] = ['succeeded', 'failed', 'cancelled'];

export type NodeState = {
  status: NodeStatus;
  attempts: number;
  output?: unknown;
  error?: string;
  startedAt?: string;
  finishedAt?: string;
  ms?: number;
};
