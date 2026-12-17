import { CATALOG, type NodeType } from '@flowforge/engine';
import { DRAG_TYPE } from './Canvas';
import { RAIL } from './node-look';
import { NodeTile } from './NodeTile';
import styles from './NodeRail.module.css';

/** The left rail: click a node type to add it, or drag it onto the canvas. */
export function NodeRail({ onAdd }: { onAdd: (type: NodeType) => void }) {
  return (
    <nav className={styles.rail} aria-label="Add a node">
      {RAIL.map((group) => (
        <div key={group.family} className={styles.group} role="group" aria-label={group.label}>
          {group.types.map((type) => (
            <button
              key={type}
              type="button"
              className={styles.item}
              draggable
              onDragStart={(e) => {
                e.dataTransfer.setData(DRAG_TYPE, type);
                e.dataTransfer.effectAllowed = 'move';
              }}
              onClick={() => onAdd(type)}
              aria-label={`Add ${CATALOG[type].label}`}
            >
              <NodeTile type={type} size={34} />
              <span className={styles.tooltip} role="tooltip">
                <strong>{CATALOG[type].label}</strong>
                {CATALOG[type].blurb}
              </span>
            </button>
          ))}
        </div>
      ))}
    </nav>
  );
}
