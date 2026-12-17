import { AlertTriangle, Info, X } from 'lucide-react';
import type { ReactNode } from 'react';
import { IconButton } from './Button';
import styles from './Banner.module.css';

/** An inline message. Errors are announced to screen readers immediately. */
export function Banner({ tone = 'error', children, onDismiss }: { tone?: 'error' | 'info'; children: ReactNode; onDismiss?: () => void }) {
  return (
    <div className={[styles.banner, styles[tone]].join(' ')} role={tone === 'error' ? 'alert' : 'status'}>
      {tone === 'error' ? <AlertTriangle size={16} /> : <Info size={16} />}
      <div className={styles.text}>{children}</div>
      {onDismiss && <IconButton label="Dismiss" icon={<X size={14} />} size="sm" onClick={onDismiss} />}
    </div>
  );
}
