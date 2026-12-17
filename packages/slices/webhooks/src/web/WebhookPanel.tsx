import { Check, Copy, KeyRound, RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { Banner, Button, Dialog, IconButton, Spinner } from '@flowforge/ui';
import { useRotateWebhook, useWebhook } from './webhooks.queries';
import styles from './WebhookPanel.module.css';

/** The workflow's secret webhook URL, with copy and rotate. */
export function WebhookPanel({ workflowId }: { workflowId: string | null }) {
  const hook = useWebhook(workflowId);
  const rotate = useRotateWebhook(workflowId);
  const [copied, setCopied] = useState(false);
  const [confirmRotate, setConfirmRotate] = useState(false);

  const url = hook.data ? `${window.location.origin}${hook.data.path}` : '';
  const copy = () =>
    navigator.clipboard?.writeText(url).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });

  return (
    <section className={styles.panel} aria-label="Webhook URL">
      <h3 className={styles.title}>
        <KeyRound size={14} /> Webhook URL
      </h3>

      {!workflowId && <p className={styles.note}>Save the workflow to get its URL.</p>}
      {hook.isLoading && <Spinner size={14} label="Loading webhook URL" />}
      {hook.error && <Banner>{hook.error.message}</Banner>}

      {hook.data && (
        <>
          <div className={styles.urlRow}>
            <code className={styles.url}>{url}</code>
            <IconButton label={copied ? 'Copied' : 'Copy URL'} icon={copied ? <Check size={14} /> : <Copy size={14} />} size="sm" onClick={copy} />
          </div>
          <p className={styles.note}>POST a JSON object here to start a run. Treat the URL like a password.</p>
          <Button size="sm" variant="ghost" icon={<RefreshCw size={13} />} onClick={() => setConfirmRotate(true)}>
            Generate a new URL
          </Button>
        </>
      )}

      <Dialog
        open={confirmRotate}
        title="Generate a new webhook URL?"
        description="The current URL stops working immediately. Anything that calls it must be updated."
        onClose={() => setConfirmRotate(false)}
        footer={
          <>
            <Button onClick={() => setConfirmRotate(false)}>Keep current URL</Button>
            <Button variant="primary" loading={rotate.isPending} onClick={() => rotate.mutate(undefined, { onSettled: () => setConfirmRotate(false) })}>
              Generate new URL
            </Button>
          </>
        }
      />
    </section>
  );
}
