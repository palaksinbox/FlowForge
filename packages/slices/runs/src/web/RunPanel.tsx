import { Ban, Check, Hand, History, X } from 'lucide-react';
import { useMemo } from 'react';
import { CATALOG, toLevels, type NodeState } from '@flowforge/engine';
import { Banner, Button, EmptyState, Spinner, StatusBadge, formatDuration, formatRelative } from '@flowforge/ui';
import type { RunSummary, RunView } from '../contract';
import { isFinished, useCancelRun, useDecide, useLiveRun, useRunHistory } from './runs.queries';
import styles from './RunPanel.module.css';

type RunPanelProps = {
  workflowId: string | null;
  runId: string | null;
  onSelectRun: (runId: string) => void;
  focusedNodeId: string | null;
  onFocusNode: (nodeId: string | null) => void;
};

/** The bottom panel in runs mode: history on the left, the selected run live on the right. */
export function RunPanel({ workflowId, runId, onSelectRun, focusedNodeId, onFocusNode }: RunPanelProps) {
  const history = useRunHistory(workflowId);
  const run = useLiveRun(runId);

  if (!workflowId) {
    return (
      <EmptyState icon={<History size={20} />} title="No runs yet">
        Save the workflow and press Run to see it here.
      </EmptyState>
    );
  }

  return (
    <div className={styles.panel}>
      <nav className={styles.history} aria-label="Run history">
        <h2 className={styles.heading}>Runs</h2>
        {history.isPending && <Spinner size={16} label="Loading runs" />}
        {history.data?.length === 0 && <p className={styles.muted}>No runs yet. Press Run to start one.</p>}
        <ul className={styles.historyList}>
          {history.data?.map((r) => (
            <HistoryItem key={r.id} run={r} selected={r.id === runId} onSelect={() => onSelectRun(r.id)} />
          ))}
        </ul>
      </nav>

      <section className={styles.detail} aria-label="Selected run">
        {!runId && <p className={styles.muted}>Select a run on the left.</p>}
        {run.isPending && runId && <Spinner size={18} label="Loading run" />}
        {run.error && <Banner>{run.error.message}</Banner>}
        {run.data && <RunDetail run={run.data} focusedNodeId={focusedNodeId} onFocusNode={onFocusNode} />}
      </section>
    </div>
  );
}

function HistoryItem({ run, selected, onSelect }: { run: RunSummary; selected: boolean; onSelect: () => void }) {
  return (
    <li>
      <button type="button" className={styles.historyItem} aria-current={selected || undefined} onClick={onSelect}>
        <StatusBadge status={run.status} compact />
        <span className={styles.historyText}>
          <span>{formatRelative(run.createdAt)}</span>
          <span className={styles.historyMeta}>{run.source === 'webhook' ? 'Webhook' : 'Manual'}</span>
        </span>
      </button>
    </li>
  );
}

function RunDetail({ run, focusedNodeId, onFocusNode }: { run: RunView; focusedNodeId: string | null; onFocusNode: (id: string | null) => void }) {
  const cancel = useCancelRun();
  const ordered = useMemo(() => orderNodes(run), [run]);
  const waiting = ordered.find(({ state }) => state.status === 'waiting');
  const focused = ordered.find(({ id }) => id === focusedNodeId) ?? null;
  const elapsed = run.startedAt ? (run.finishedAt ? Date.parse(run.finishedAt) : Date.now()) - Date.parse(run.startedAt) : undefined;

  return (
    <div className={styles.runGrid}>
      <div className={styles.timelineCol}>
        <header className={styles.runHead}>
          <StatusBadge status={run.status} />
          <span className={styles.muted}>
            Started {formatRelative(run.createdAt)}
            {elapsed !== undefined && isFinished(run) && ` · took ${formatDuration(elapsed)}`}
          </span>
          {!isFinished(run) && (
            <Button size="sm" variant="ghost" icon={<Ban size={14} />} loading={cancel.isPending} onClick={() => cancel.mutate(run.id)} className={styles.cancel}>
              Cancel run
            </Button>
          )}
        </header>

        {run.error && <Banner>{run.error}</Banner>}
        {cancel.error && <Banner>{cancel.error.message}</Banner>}
        {waiting && run.status === 'waiting' && <ApprovalCard runId={run.id} nodeId={waiting.id} state={waiting.state} />}

        <ol className={styles.timeline}>
          {ordered.map(({ id, label, state }) => (
            <li key={id}>
              <button type="button" className={styles.step} aria-current={id === focusedNodeId || undefined} onClick={() => onFocusNode(id === focusedNodeId ? null : id)}>
                <StatusBadge status={state.status} compact />
                <span className={styles.stepName}>
                  {label}
                  <code className={styles.stepId}>{id}</code>
                </span>
                <span className={styles.stepMeta}>
                  {state.attempts > 1 && `${state.attempts} tries · `}
                  {state.ms !== undefined && formatDuration(state.ms)}
                </span>
              </button>
            </li>
          ))}
        </ol>
      </div>

      <div className={styles.outputCol}>
        {focused ? (
          <>
            <h3 className={styles.outputTitle}>
              {focused.label} <code className={styles.stepId}>{focused.id}</code>
            </h3>
            {focused.state.error && <Banner>{focused.state.error}</Banner>}
            <JsonBlock label="Output" value={focused.state.output} empty="This step has no output yet." />
          </>
        ) : (
          <>
            <h3 className={styles.outputTitle}>Trigger payload</h3>
            <JsonBlock label="Payload" value={run.trigger} empty="Empty payload." />
            <p className={styles.muted}>Select a step to see what it produced.</p>
          </>
        )}
      </div>
    </div>
  );
}

function ApprovalCard({ runId, nodeId, state }: { runId: string; nodeId: string; state: NodeState }) {
  const decide = useDecide();
  const message = (state.output as { message?: string } | undefined)?.message || 'Approve to continue';
  return (
    <div className={styles.approval} role="region" aria-label="Approval needed">
      <Hand size={18} className={styles.approvalIcon} />
      <div className={styles.approvalText}>
        <strong>Waiting for your decision</strong>
        <p>{message}</p>
        {decide.error && <Banner>{decide.error.message}</Banner>}
      </div>
      <div className={styles.approvalActions}>
        <Button size="sm" variant="danger" icon={<X size={14} />} disabled={decide.isPending} onClick={() => decide.mutate({ runId, nodeId, approved: false })}>
          Reject
        </Button>
        <Button size="sm" variant="primary" icon={<Check size={14} />} loading={decide.isPending} onClick={() => decide.mutate({ runId, nodeId, approved: true })}>
          Approve
        </Button>
      </div>
    </div>
  );
}

function JsonBlock({ label, value, empty }: { label: string; value: unknown; empty: string }) {
  if (value === undefined || (typeof value === 'object' && value !== null && Object.keys(value).length === 0)) {
    return <p className={styles.muted}>{empty}</p>;
  }
  return (
    <pre className={styles.json} aria-label={label} tabIndex={0}>
      {JSON.stringify(value, null, 2)}
    </pre>
  );
}

/** Steps in execution order (by dependency level), with their state; nodes not reached yet are "pending". */
function orderNodes(run: RunView) {
  let order: string[];
  try {
    order = toLevels(run.graph).flat();
  } catch {
    order = run.graph.nodes.map((n) => n.id);
  }
  const byId = new Map(run.graph.nodes.map((n) => [n.id, n]));
  return order.map((id) => {
    const node = byId.get(id)!;
    return {
      id,
      label: node.label || CATALOG[node.type].label,
      state: run.nodes[id] ?? ({ status: 'pending', attempts: 0 } as NodeState),
    };
  });
}
