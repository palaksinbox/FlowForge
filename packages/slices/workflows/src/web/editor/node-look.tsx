import { Braces, GitBranch, Globe, MousePointerClick, Sparkles, UserCheck, Webhook } from 'lucide-react';
import type { ReactNode } from 'react';
import type { NodeType } from '@flowforge/engine';

/** How each node type looks: an icon and a family that sets its icon tile colour. */
export type NodeFamily = 'trigger' | 'action' | 'logic' | 'human';

const LOOK: Record<NodeType, { icon: (size: number) => ReactNode; family: NodeFamily }> = {
  manual: { icon: (s) => <MousePointerClick size={s} />, family: 'trigger' },
  webhook: { icon: (s) => <Webhook size={s} />, family: 'trigger' },
  http: { icon: (s) => <Globe size={s} />, family: 'action' },
  llm: { icon: (s) => <Sparkles size={s} />, family: 'action' },
  transform: { icon: (s) => <Braces size={s} />, family: 'logic' },
  condition: { icon: (s) => <GitBranch size={s} />, family: 'logic' },
  approval: { icon: (s) => <UserCheck size={s} />, family: 'human' },
};

export const nodeIcon = (type: NodeType, size = 16) => LOOK[type].icon(size);
export const nodeFamily = (type: NodeType) => LOOK[type].family;

/** Order of the node rail, grouped by family. */
export const RAIL: { family: NodeFamily; label: string; types: NodeType[] }[] = [
  { family: 'trigger', label: 'Triggers', types: ['manual', 'webhook'] },
  { family: 'action', label: 'Actions', types: ['http', 'llm'] },
  { family: 'logic', label: 'Logic', types: ['transform', 'condition'] },
  { family: 'human', label: 'People', types: ['approval'] },
];
