/**
 * The one-screen workflow view. Composes three slices:
 *   workflows -> the editor (canvas, rail, inspector)
 *   runs      -> the Run button, the run panel, live node states on the canvas
 *   webhooks  -> the webhook URL panel inside the inspector
 * The slices never import each other; this file passes data between them.
 */
import { useNavigate } from '@tanstack/react-router';
import { RunButton, RunPanel, useLiveRun } from '@flowforge/runs/web';
import { WebhookPanel } from '@flowforge/webhooks/web';
import { WorkflowEditor, type EditorMode } from '@flowforge/workflows/web';

export type WorkflowSearch = { mode?: 'runs'; run?: string; node?: string };

export function WorkflowScreen({ workflowId, search }: { workflowId: string | null; search: WorkflowSearch }) {
  const navigate = useNavigate();
  const mode: EditorMode = search.mode === 'runs' ? 'runs' : 'edit';
  const run = useLiveRun(mode === 'runs' ? search.run ?? null : null);

  const setSearch = (next: WorkflowSearch) =>
    navigate({ to: '/workflows/$workflowId', params: { workflowId: workflowId ?? 'new' }, search: next, replace: true });

  return (
    <WorkflowEditor
      workflowId={workflowId}
      mode={mode}
      onModeChange={(m) => setSearch(m === 'runs' ? { mode: 'runs', run: search.run } : {})}
      onCreated={(id) => navigate({ to: '/workflows/$workflowId', params: { workflowId: id }, search, replace: true })}
      onBack={() => navigate({ to: '/' })}
      runStates={run.data?.nodes}
      focusedNodeId={search.node ?? null}
      onFocusNode={(node) => setSearch({ ...search, node: node ?? undefined })}
      renderRunButton={({ ensureSaved }) => (
        <RunButton
          ensureSaved={ensureSaved}
          onStarted={(runId, savedId) =>
            navigate({ to: '/workflows/$workflowId', params: { workflowId: savedId }, search: { mode: 'runs', run: runId } })
          }
        />
      )}
      renderRunPanel={({ workflowId: savedId }) => (
        <RunPanel
          workflowId={savedId}
          runId={search.run ?? null}
          onSelectRun={(runId) => setSearch({ mode: 'runs', run: runId })}
          focusedNodeId={search.node ?? null}
          onFocusNode={(node) => setSearch({ ...search, node: node ?? undefined })}
        />
      )}
      renderNodeExtras={({ type, workflowId: savedId }) => (type === 'webhook' ? <WebhookPanel workflowId={savedId} /> : null)}
    />
  );
}
