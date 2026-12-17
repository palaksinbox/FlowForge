import { Play } from 'lucide-react';
import { useState } from 'react';
import { Banner, Button, Dialog, TextAreaField } from '@flowforge/ui';
import { useStartRun } from './runs.queries';

type RunButtonProps = {
  /** Saves the workflow if needed and returns its id (null when saving failed). */
  ensureSaved: () => Promise<string | null>;
  onStarted: (runId: string, workflowId: string) => void;
};

/** "Run" on the top bar: asks for an optional JSON payload, saves, starts the run. */
export function RunButton({ ensureSaved, onStarted }: RunButtonProps) {
  const [open, setOpen] = useState(false);
  const [payload, setPayload] = useState('{\n  "name": "Ada"\n}');
  const [jsonError, setJsonError] = useState<string>();
  const start = useStartRun();
  const [saving, setSaving] = useState(false);

  async function run() {
    let parsed: unknown;
    try {
      parsed = JSON.parse(payload.trim() || '{}');
    } catch {
      return setJsonError('This is not valid JSON.');
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return setJsonError('Use a JSON object, like {"name": "Ada"}.');
    setJsonError(undefined);

    setSaving(true);
    const workflowId = await ensureSaved();
    setSaving(false);
    if (!workflowId) return setOpen(false); // the editor shows why saving failed

    start.mutate(
      { workflowId, payload: parsed as Record<string, unknown> },
      {
        onSuccess: ({ runId }) => {
          setOpen(false);
          onStarted(runId, workflowId);
        },
      },
    );
  }

  return (
    <>
      <Button variant="accent" icon={<Play size={14} fill="currentColor" />} onClick={() => setOpen(true)}>
        Run
      </Button>
      <Dialog
        open={open}
        title="Run workflow"
        description="Nodes read this payload as {{trigger.<field>}}. Unsaved changes are saved first."
        onClose={() => setOpen(false)}
        footer={
          <>
            <Button onClick={() => setOpen(false)}>Cancel</Button>
            <Button variant="primary" icon={<Play size={14} fill="currentColor" />} loading={saving || start.isPending} onClick={() => void run()}>
              Start run
            </Button>
          </>
        }
      >
        {start.error && <Banner>{start.error.message}</Banner>}
        <TextAreaField label="Payload (JSON object)" mono rows={6} value={payload} error={jsonError} onChange={(e) => setPayload(e.target.value)} />
      </Dialog>
    </>
  );
}
