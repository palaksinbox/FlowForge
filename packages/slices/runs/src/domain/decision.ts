import { NODE_ID_RE } from '@flowforge/engine';
import type { Run } from './run';

export type DecisionCheck = { ok: true; message: string } | { ok: false; reason: 'unknown_node' | 'not_waiting' };

/** An approval can be decided only while the run is paused on that approval node. */
export function checkDecision(run: Run, nodeId: string): DecisionCheck {
  // Node ids become MongoDB field names, so only well-formed ids may pass.
  if (!NODE_ID_RE.test(nodeId)) return { ok: false, reason: 'unknown_node' };

  const isApproval = run.graph.nodes.some((n) => n.id === nodeId && n.type === 'approval');
  const state = run.nodes[nodeId];
  if (!isApproval || run.status !== 'waiting' || state?.status !== 'waiting') return { ok: false, reason: 'not_waiting' };

  const message = (state.output as { message?: unknown } | undefined)?.message;
  return { ok: true, message: typeof message === 'string' ? message : '' };
}
