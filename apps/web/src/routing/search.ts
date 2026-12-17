import type { WorkflowSearch } from '../screens/WorkflowScreen';

/** Reads ?mode=runs&run=<id>&node=<id> from the URL, ignoring anything unexpected. */
export function parseWorkflowSearch(search: Record<string, unknown>): WorkflowSearch {
  const id = (v: unknown) => (typeof v === 'string' && /^[\w-]{1,64}$/.test(v) ? v : undefined);
  return {
    mode: search.mode === 'runs' ? 'runs' : undefined,
    run: id(search.run),
    node: id(search.node),
  };
}
