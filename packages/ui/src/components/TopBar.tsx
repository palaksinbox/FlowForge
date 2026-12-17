import { Workflow } from 'lucide-react';
import type { ReactNode } from 'react';
import styles from './TopBar.module.css';

type TopBarProps = {
  /** Rendered after the brand, e.g. breadcrumbs or an editable title. */
  children?: ReactNode;
  /** Right-aligned actions. */
  actions?: ReactNode;
  onBrandClick?: () => void;
};

/** The oxblood application bar shared by every screen. */
export function TopBar({ children, actions, onBrandClick }: TopBarProps) {
  return (
    <header className={styles.bar}>
      <button type="button" className={styles.brand} onClick={onBrandClick}>
        <span className={styles.mark} aria-hidden>
          <Workflow size={16} strokeWidth={2.25} />
        </span>
        FlowForge
      </button>
      {children && <div className={styles.middle}>{children}</div>}
      <div className={styles.spacer} />
      {actions && <div className={styles.actions}>{actions}</div>}
    </header>
  );
}
