import type { NodeType } from '@flowforge/engine';
import { nodeFamily, nodeIcon } from './node-look';
import styles from './node-look.module.css';

/** The rounded icon square for a node type. */
export function NodeTile({ type, size = 32 }: { type: NodeType; size?: number }) {
  return (
    <span className={`${styles.tile} ${styles[nodeFamily(type)]}`} style={{ width: size, height: size }} aria-hidden>
      {nodeIcon(type, Math.round(size / 2))}
    </span>
  );
}
