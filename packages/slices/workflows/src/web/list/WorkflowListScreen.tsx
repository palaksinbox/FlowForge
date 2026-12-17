import { LogOut, Plus, Trash2, Workflow } from 'lucide-react';
import { useState } from 'react';
import { Banner, Button, Dialog, EmptyState, IconButton, Spinner, TopBar, formatRelative } from '@flowforge/ui';
import type { WorkflowSummary } from '../../contract';
import { useDeleteWorkflow, useWorkflowList } from '../workflows.queries';
import styles from './WorkflowListScreen.module.css';

type Props = {
  userEmail?: string;
  onOpen: (id: string) => void;
  onCreate: () => void;
  onSignOut: () => void;
};

export function WorkflowListScreen({ userEmail, onOpen, onCreate, onSignOut }: Props) {
  const list = useWorkflowList();
  const remove = useDeleteWorkflow();
  const [toDelete, setToDelete] = useState<WorkflowSummary | null>(null);

  return (
    <div className={styles.screen}>
      <TopBar
        actions={
          <>
            {userEmail && <span className={styles.user}>{userEmail}</span>}
            <Button variant="onChrome" size="sm" icon={<LogOut size={14} />} onClick={onSignOut}>
              Sign out
            </Button>
          </>
        }
      />

      <main className={styles.page}>
        <header className={styles.head}>
          <div>
            <h1 className={styles.title}>Workflows</h1>
            <p className={styles.subtitle}>Each workflow is a graph of steps. Open one to edit it or watch its runs.</p>
          </div>
          <Button variant="primary" icon={<Plus size={16} />} onClick={onCreate}>
            New workflow
          </Button>
        </header>

        {list.isPending && (
          <div className={styles.loading}>
            <Spinner size={20} label="Loading workflows" />
          </div>
        )}
        {list.error && <Banner>{list.error.message}</Banner>}
        {remove.error && <Banner onDismiss={remove.reset}>{remove.error.message}</Banner>}

        {list.data?.length === 0 && (
          <EmptyState
            icon={<Workflow size={22} />}
            title="Start your first workflow"
            action={
              <Button variant="primary" icon={<Plus size={16} />} onClick={onCreate}>
                New workflow
              </Button>
            }
          >
            Begin with a trigger, then add HTTP calls, LLM steps, conditions or approvals.
          </EmptyState>
        )}

        {!!list.data?.length && (
          <ul className={styles.grid}>
            {list.data.map((w) => (
              <li key={w.id} className={styles.card}>
                <button type="button" className={styles.open} onClick={() => onOpen(w.id)}>
                  <span className={styles.cardIcon} aria-hidden>
                    <Workflow size={18} />
                  </span>
                  <span className={styles.cardName}>{w.name}</span>
                  <span className={styles.cardMeta}>
                    {w.nodeCount} {w.nodeCount === 1 ? 'node' : 'nodes'} · edited {formatRelative(w.updatedAt)}
                  </span>
                </button>
                <IconButton label={`Delete ${w.name}`} icon={<Trash2 size={15} />} size="sm" className={styles.delete} onClick={() => setToDelete(w)} />
              </li>
            ))}
          </ul>
        )}
      </main>

      <Dialog
        open={!!toDelete}
        title="Delete this workflow?"
        description={
          <>
            <strong>{toDelete?.name}</strong> will be deleted. Runs already in history stay until they expire.
          </>
        }
        onClose={() => setToDelete(null)}
        footer={
          <>
            <Button onClick={() => setToDelete(null)}>Keep it</Button>
            <Button
              variant="danger"
              loading={remove.isPending}
              onClick={() => toDelete && remove.mutate(toDelete.id, { onSettled: () => setToDelete(null) })}
            >
              Delete workflow
            </Button>
          </>
        }
      />
    </div>
  );
}
