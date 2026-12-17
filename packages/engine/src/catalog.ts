import { z } from 'zod';
import type { NodeType } from './types';

/** One input in the node's settings form. The editor renders these generically. */
export type Field = {
  key: string;
  label: string;
  kind: 'text' | 'textarea' | 'select' | 'number';
  options?: string[];
  placeholder?: string;
  help?: string;
  /** People may paste secrets here (API keys, tokens). The editor warns that values are stored in plain text. */
  sensitive?: boolean;
};

export type NodeSpec = {
  label: string;
  blurb: string;
  trigger?: boolean;
  fields: Field[];
  defaults: Record<string, unknown>;
  schema: z.ZodType;
  /** Keys a downstream template can read, shown as hints in the editor. */
  outputs: string[];
  /** Max executions per run. Only safe-to-repeat work gets more than 1. */
  attempts: (config: Record<string, unknown>) => number;
};

export const OPS = ['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'contains', 'truthy'] as const;
export const HTTP_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const;
const IDEMPOTENT_METHODS = ['GET', 'PUT', 'DELETE'];

const template = (max = 10_000) => z.string().max(max);

const jsonObjectString = z
  .string()
  .max(5000)
  .default('{}')
  .refine(isJsonObject, 'must be a JSON object, for example {"Accept":"application/json"}');

function isJsonObject(s: string): boolean {
  try {
    const v = JSON.parse(s);
    return !!v && typeof v === 'object' && !Array.isArray(v);
  } catch {
    return false;
  }
}

const once = () => 1;

const manual: NodeSpec = {
  label: 'Manual trigger',
  blurb: 'Starts when you press Run. Its output is the run payload.',
  trigger: true,
  fields: [],
  defaults: {},
  schema: z.object({}),
  outputs: ['<payload fields>'],
  attempts: once,
};

const webhook: NodeSpec = {
  label: 'Webhook trigger',
  blurb: 'Starts when something POSTs JSON to this workflow\u2019s webhook URL.',
  trigger: true,
  fields: [],
  defaults: {},
  schema: z.object({}),
  outputs: ['<posted JSON fields>'],
  attempts: once,
};

const http: NodeSpec = {
  label: 'HTTP request',
  blurb: 'Calls a public URL. 4xx responses are returned so you can branch on them; 429 and 5xx fail (and GET retries).',
  fields: [
    { key: 'method', label: 'Method', kind: 'select', options: [...HTTP_METHODS] },
    { key: 'url', label: 'URL', kind: 'text', placeholder: 'https://api.example.com/items/{{trigger.id}}' },
    { key: 'headers', label: 'Headers (JSON object)', kind: 'textarea', placeholder: '{"Accept":"application/json"}', sensitive: true },
    { key: 'body', label: 'Body', kind: 'textarea', help: 'Ignored for GET.', sensitive: true },
  ],
  defaults: { method: 'GET', url: '', headers: '{}', body: '' },
  schema: z.object({
    method: z.enum(HTTP_METHODS).default('GET'),
    url: template(2000).min(1, 'URL is required'),
    headers: jsonObjectString,
    body: template().default(''),
  }),
  outputs: ['status', 'ok', 'body', 'headers.location'],
  attempts: (c) => (IDEMPOTENT_METHODS.includes(String(c.method ?? 'GET')) ? 3 : 1),
};

const transform: NodeSpec = {
  label: 'Transform',
  blurb: 'Builds text from upstream data. If the result is JSON it is also parsed into .json.',
  fields: [{ key: 'template', label: 'Template', kind: 'textarea', placeholder: 'Hello {{trigger.name}}' }],
  defaults: { template: '' },
  schema: z.object({ template: template().min(1, 'Template is required') }),
  outputs: ['text', 'json'],
  attempts: once,
};

const llm: NodeSpec = {
  label: 'LLM call',
  blurb: 'Sends a prompt to the model configured on the worker.',
  fields: [
    { key: 'system', label: 'System prompt (optional)', kind: 'textarea' },
    { key: 'prompt', label: 'Prompt', kind: 'textarea', placeholder: 'Summarise: {{http1.body}}' },
  ],
  defaults: { system: '', prompt: '' },
  schema: z.object({
    system: template(4000).default(''),
    prompt: template().min(1, 'Prompt is required'),
  }),
  outputs: ['text'],
  attempts: () => 3,
};

const condition: NodeSpec = {
  label: 'Condition',
  blurb: 'Routes the run down the true or false branch. The branch not taken is skipped.',
  fields: [
    { key: 'left', label: 'Left value', kind: 'text', placeholder: '{{http1.status}}' },
    { key: 'op', label: 'Operator', kind: 'select', options: [...OPS] },
    { key: 'right', label: 'Right value', kind: 'text', help: 'Not used by truthy.' },
  ],
  defaults: { left: '', op: 'eq', right: '' },
  schema: z.object({
    left: template(2000),
    op: z.enum(OPS).default('eq'),
    right: template(2000).default(''),
  }),
  outputs: ['result'],
  attempts: once,
};

const approval: NodeSpec = {
  label: 'Manual approval',
  blurb: 'Pauses the run until someone approves or rejects it.',
  fields: [{ key: 'message', label: 'Message shown to the approver', kind: 'textarea' }],
  defaults: { message: 'Approve to continue' },
  schema: z.object({ message: template(2000).default('Approve to continue') }),
  outputs: ['approved', 'message'],
  attempts: once,
};

export const CATALOG: Record<NodeType, NodeSpec> = { manual, webhook, http, transform, llm, condition, approval };
