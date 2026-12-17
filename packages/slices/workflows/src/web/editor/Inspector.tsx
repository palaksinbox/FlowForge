import { ShieldAlert, Trash2 } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { CATALOG, type Field } from '@flowforge/engine';
import { Button, SelectField, TextAreaField, TextField } from '@flowforge/ui';
import { configErrors, outputHints, type CanvasNode } from './graph-mapping';
import { NodeTile } from './NodeTile';
import styles from './Inspector.module.css';

type InspectorProps = {
  node: CanvasNode;
  upstream: CanvasNode[];
  onChange: (patch: { label?: string; config?: Record<string, unknown> }) => void;
  onDelete: () => void;
  /** Extra panel for this node, supplied by the app (for example the webhook URL). */
  extras?: ReactNode;
};

/** Settings for the selected node, validated live with the server's schema. */
export function Inspector({ node, upstream, onChange, onDelete, extras }: InspectorProps) {
  const spec = CATALOG[node.data.type];
  const config = { ...spec.defaults, ...node.data.config };
  const errors = configErrors(node.data.type, config);
  const setField = (key: string, value: string) => onChange({ config: { ...config, [key]: value } });

  const available = [...new Set(['{{trigger.<field>}}', ...upstream.flatMap((u) => outputHints(u.id, u.data.type))])];

  return (
    <aside className={styles.panel} aria-label="Node settings">
      <header className={styles.header}>
        <NodeTile type={node.data.type} size={36} />
        <div>
          <h2 className={styles.title}>{spec.label}</h2>
          <code className={styles.id}>{node.id}</code>
        </div>
      </header>
      <p className={styles.blurb}>{spec.blurb}</p>

      <div className={styles.fields}>
        <TextField label="Label" placeholder={spec.label} maxLength={60} value={node.data.label ?? ''} onChange={(e) => onChange({ label: e.target.value })} />
        {spec.fields.map((field) => (
          <ConfigField key={field.key} field={field} value={String(config[field.key] ?? '')} error={errors.get(field.key)} onChange={(v) => setField(field.key, v)} />
        ))}
      </div>

      {extras}

      <section className={styles.hints}>
        <h3 className={styles.hintTitle}>Later nodes can use</h3>
        <HintChips hints={outputHints(node.id, node.data.type)} />
        {upstream.length > 0 && (
          <>
            <h3 className={styles.hintTitle}>You can use here</h3>
            <HintChips hints={available} />
          </>
        )}
      </section>

      <Button variant="danger" size="sm" icon={<Trash2 size={14} />} onClick={onDelete} className={styles.delete}>
        Delete node
      </Button>
    </aside>
  );
}

/** Until encrypted credentials exist, anything typed here is saved and shown in run output as-is. */
const PLAIN_TEXT_WARNING = 'Saved in plain text and visible in run output. Use dummy keys only for now.';

function ConfigField({ field, value, error, onChange }: { field: Field; value: string; error?: string; onChange: (v: string) => void }) {
  const hint = field.sensitive ? (
    <>
      {field.help && <span>{field.help} </span>}
      <span className={styles.sensitive}>
        <ShieldAlert size={12} aria-hidden /> {PLAIN_TEXT_WARNING}
      </span>
    </>
  ) : (
    field.help
  );
  const common = { label: field.label, hint, error, value, placeholder: field.placeholder };
  if (field.kind === 'select') return <SelectField {...common} options={field.options ?? []} onChange={(e) => onChange(e.target.value)} />;
  if (field.kind === 'textarea') return <TextAreaField {...common} mono onChange={(e) => onChange(e.target.value)} />;
  return <TextField {...common} mono onChange={(e) => onChange(e.target.value)} />;
}

/** Click a hint to copy it, ready to paste into a template field. */
function HintChips({ hints }: { hints: string[] }) {
  const [copied, setCopied] = useState<string | null>(null);
  const copy = (hint: string) =>
    navigator.clipboard?.writeText(hint).then(() => {
      setCopied(hint);
      setTimeout(() => setCopied(null), 1200);
    });
  return (
    <div className={styles.chips}>
      {hints.map((h) => (
        <button key={h} type="button" className={styles.chip} onClick={() => copy(h)} title="Copy">
          {copied === h ? 'Copied' : h}
        </button>
      ))}
    </div>
  );
}
