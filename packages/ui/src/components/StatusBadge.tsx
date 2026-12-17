import { AlertTriangle, Ban, Check, CircleDashed, Clock, Hand, MinusCircle } from 'lucide-react';
import type { ReactNode } from 'react';
import { Spinner } from './Spinner';
import styles from './StatusBadge.module.css';

export type Status = 'pending' | 'queued' | 'running' | 'waiting' | 'succeeded' | 'failed' | 'skipped' | 'cancelled';

const LOOK: Record<Status, { label: string; icon: ReactNode }> = {
  pending: { label: 'Not started', icon: <CircleDashed size={13} /> },
  queued: { label: 'Queued', icon: <Clock size={13} /> },
  running: { label: 'Running', icon: <Spinner size={11} /> },
  waiting: { label: 'Waiting for approval', icon: <Hand size={13} /> },
  succeeded: { label: 'Succeeded', icon: <Check size={13} strokeWidth={2.5} /> },
  failed: { label: 'Failed', icon: <AlertTriangle size={13} /> },
  skipped: { label: 'Skipped', icon: <MinusCircle size={13} /> },
  cancelled: { label: 'Cancelled', icon: <Ban size={13} /> },
};

export const statusLabel = (status: Status) => LOOK[status].label;
export const statusIcon = (status: Status) => LOOK[status].icon;

/** Colour + icon + words, so status never depends on colour alone. */
export function StatusBadge({ status, compact = false }: { status: Status; compact?: boolean }) {
  const look = LOOK[status];
  return (
    <span className={[styles.badge, styles[status], compact && styles.compact].filter(Boolean).join(' ')}>
      {look.icon}
      {compact ? <span className="sr-only">{look.label}</span> : look.label}
    </span>
  );
}
