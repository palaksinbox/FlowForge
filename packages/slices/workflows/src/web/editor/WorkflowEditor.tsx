import { ReactFlowProvider } from '@xyflow/react';
import '@xyflow/react/dist/base.css';
import { ChevronLeft, Hammer, History, Save } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { NodeState, NodeType } from '@flowforge/engine';
import { Banner, Button, Segmented, Spinner, TopBar } from '@flowforge/ui';
import { Canvas } from './Canvas';
import { upstreamOf } from './graph-mapping';
import { Inspector } from './Inspector';
import { NodeRail } from './NodeRail';
import { useWorkflowDraft } from './useWorkflowDraft';
import styles from './WorkflowEditor.module.css';

export type EditorMode = 'edit' | 'runs';

export type WorkflowEditorProps = {
  /** null for a workflow that has not been saved yet. */
  workflowId: string | null;
  mode: EditorMode;
  onModeChange: (mode: EditorMode) => void;
  /** Called after the first save of a new workflow, so the app can update the URL. */
  onCreated: (id: string) => void;
  onBack: () => void;
  /** Node states of the run being watched (runs mode). */
  runStates?: Record<string, NodeState>;
  /** Selected node in runs mode, kept in sync with the run panel. */
  focusedNodeId?: string | null;
  onFocusNode?: (id: string | null) => void;
  /** Slots filled by the app with other slices' UI. */
  renderRunButton?: (ctx: { ensureSaved: () => Promise<string | null> }) => ReactNode;
  renderRunPanel?: (ctx: { workflowId: string | null }) => ReactNode;
  renderNodeExtras?: (ctx: { nodeId: string; type: NodeType; workflowId: string | null; saved: boolean }) => ReactNode;
};

/** The one-screen workflow editor: rail, canvas, inspector; in runs mode the canvas shows a run and a panel slides up. */
export function WorkflowEditor(props: WorkflowEditorProps) {
  return (
    <ReactFlowProvider>
      <EditorLayout {...props} />
    </ReactFlowProvider>
  );
}

function EditorLayout(props: WorkflowEditorProps) {
  const { workflowId, mode } = props;
  const draft = useWorkflowDraft(workflowId);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const watching = mode === 'runs';

  const selected = draft.nodes.find((n) => n.id === (watching ? props.focusedNodeId : selectedId)) ?? null;
  const upstream = useMemo(
    () => (selected ? draft.nodes.filter((n) => upstreamOf(selected.id, draft.edges).includes(n.id)) : []),
    [selected, draft.nodes, draft.edges],
  );

  useSaveShortcut(() => void save());
  useUnsavedChangesWarning(draft.dirty && !!workflowId);

  async function save() {
    const id = await draft.save();
    if (id && id !== workflowId) props.onCreated(id);
  }

  const ensureSaved = async () => {
    const id = await draft.ensureSaved();
    if (id && id !== workflowId) props.onCreated(id);
    return id;
  };

  if (draft.loadError) {
    return (
      <div className={styles.screen}>
        <TopBar onBrandClick={props.onBack} />
        <div className={styles.centered}>
          <Banner>{draft.loadError}</Banner>
          <Button onClick={props.onBack}>Back to workflows</Button>
        </div>
      </div>
    );
  }

  const select = (id: string | null) => (watching ? props.onFocusNode?.(id) : setSelectedId(id));

  return (
    <div className={styles.screen}>
      <TopBar
        onBrandClick={props.onBack}
        actions={
          <>
            <SaveState dirty={draft.dirty} saving={draft.saving} />
            <Segmented
              label="View"
              tone="chrome"
              value={mode}
              onChange={props.onModeChange}
              options={[
                { value: 'edit', label: 'Edit', icon: <Hammer size={13} /> },
                { value: 'runs', label: 'Runs', icon: <History size={13} /> },
              ]}
            />
            <Button variant="onChrome" icon={<Save size={15} />} loading={draft.saving} onClick={() => void save()}>
              Save
            </Button>
            {props.renderRunButton?.({ ensureSaved })}
          </>
        }
      >
        <button type="button" className={styles.crumb} onClick={props.onBack}>
          <ChevronLeft size={15} />
          Workflows
        </button>
        <input
          className={styles.name}
          aria-label="Workflow name"
          value={draft.name}
          maxLength={80}
          onChange={(e) => draft.setName(e.target.value)}
        />
      </TopBar>

      {draft.loading ? (
        <div className={styles.centered}>
          <Spinner size={22} label="Loading workflow" />
        </div>
      ) : (
        <div className={[styles.body, watching ? styles.watching : styles.editing].join(' ')}>
          {!watching && <NodeRail onAdd={(type) => setSelectedId(draft.addNode(type))} />}

          <div className={styles.stage}>
            {draft.error && (
              <div className={styles.banner}>
                <Banner onDismiss={draft.clearError}>{draft.error}</Banner>
              </div>
            )}
            <Canvas draft={draft} runStates={watching ? props.runStates ?? {} : undefined} selectedId={selected?.id ?? null} onSelect={select} />
          </div>

          {!watching && (
            <div className={styles.side}>
              {selected ? (
                <Inspector
                  key={selected.id}
                  node={selected}
                  upstream={upstream}
                  onChange={(patch) => draft.updateNode(selected.id, patch)}
                  onDelete={() => {
                    draft.removeNode(selected.id);
                    setSelectedId(null);
                  }}
                  extras={props.renderNodeExtras?.({ nodeId: selected.id, type: selected.data.type, workflowId, saved: !draft.dirty })}
                />
              ) : (
                <div className={styles.sideEmpty}>
                  <h2>Nothing selected</h2>
                  <p>Select a node to edit its settings, or add one from the left. Connect nodes by dragging from a dot on the right edge of one to another.</p>
                  <p className={styles.kbd}>
                    <kbd>Ctrl</kbd> + <kbd>S</kbd> saves · <kbd>Delete</kbd> removes the selection
                  </p>
                </div>
              )}
            </div>
          )}

          {watching && <div className={styles.runPanel}>{props.renderRunPanel?.({ workflowId })}</div>}
        </div>
      )}

      <div className={styles.narrow}>
        <p>The editor needs a screen at least 1024 px wide.</p>
        <Button onClick={props.onBack}>Back to workflows</Button>
      </div>
    </div>
  );
}

function SaveState({ dirty, saving }: { dirty: boolean; saving: boolean }) {
  const text = saving ? 'Saving…' : dirty ? 'Unsaved changes' : 'All changes saved';
  return (
    <span className={[styles.saveState, dirty && !saving && styles.unsaved].filter(Boolean).join(' ')} role="status">
      <span className={styles.dot} aria-hidden />
      {text}
    </span>
  );
}

function useSaveShortcut(onSave: () => void) {
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        onSave();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [onSave]);
}

function useUnsavedChangesWarning(active: boolean) {
  useEffect(() => {
    if (!active) return;
    const handler = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [active]);
}
