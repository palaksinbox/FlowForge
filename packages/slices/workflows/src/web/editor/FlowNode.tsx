import { Handle, Position, type NodeProps } from '@xyflow/react';
import { AlertCircle } from 'lucide-react';
import { memo } from 'react';
import { CATALOG } from '@flowforge/engine';
import { formatDuration, StatusBadge } from '@flowforge/ui';
import { configErrors, summarize, type CanvasNode } from './graph-mapping';
import { NodeTile } from './NodeTile';
import styles from './FlowNode.module.css';

/** One node on the canvas. In runs mode it shows the node's run status instead of its settings summary. */
export const FlowNode = memo(function FlowNode({ id, data, selected }: NodeProps<CanvasNode>) {
  const spec = CATALOG[data.type];
  const run = data.run;
  const invalid = !run && (data.flagged || configErrors(data.type, data.config).size > 0);
  const classes = [styles.node, selected && styles.selected, invalid && styles.invalid, run && styles[`run_${run.status}`]]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={classes}>
      {!spec.trigger && <Handle type="target" position={Position.Left} className={styles.handle} />}

      <div className={styles.head}>
        <NodeTile type={data.type} size={30} />
        <div className={styles.titles}>
          <div className={styles.title}>{data.label || spec.label}</div>
          <div className={styles.id}>{id}</div>
        </div>
        {invalid && <AlertCircle size={16} className={styles.invalidIcon} aria-label="Needs attention" />}
      </div>

      {run ? (
        <div className={styles.runLine}>
          <StatusBadge status={run.status} />
          {run.ms !== undefined && <span className={styles.ms}>{formatDuration(run.ms)}</span>}
          {run.attempts > 1 && <span className={styles.ms}>{run.attempts} tries</span>}
        </div>
      ) : (
        <div className={styles.summary}>{summarize(data.type, data.config)}</div>
      )}
      {run?.error && <div className={styles.error}>{run.error}</div>}

      {data.type === 'condition' ? (
        <>
          <Handle id="true" type="source" position={Position.Right} className={`${styles.handle} ${styles.branchTrue}`} style={{ top: '35%' }} />
          <Handle id="false" type="source" position={Position.Right} className={`${styles.handle} ${styles.branchFalse}`} style={{ top: '72%' }} />
        </>
      ) : (
        <Handle type="source" position={Position.Right} className={styles.handle} />
      )}
    </div>
  );
});
