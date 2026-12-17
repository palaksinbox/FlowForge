import { useId, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import styles from './Field.module.css';

type FieldShellProps = {
  label: string;
  hint?: ReactNode;
  error?: string;
  children: (control: { id: string; describedBy?: string; invalid: boolean }) => ReactNode;
};

/** Label, control, hint and error, wired together for screen readers. */
export function Field({ label, hint, error, children }: FieldShellProps) {
  const id = useId();
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [errorId, hintId].filter(Boolean).join(' ') || undefined;
  return (
    <div className={styles.field}>
      <label htmlFor={id} className={styles.label}>
        {label}
      </label>
      {children({ id, describedBy, invalid: !!error })}
      {error && (
        <p id={errorId} className={styles.error}>
          {error}
        </p>
      )}
      {hint && (
        <p id={hintId} className={styles.hint}>
          {hint}
        </p>
      )}
    </div>
  );
}

type Common = { label: string; hint?: ReactNode; error?: string; mono?: boolean };

export function TextField({ label, hint, error, mono, className, ...input }: Common & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <Field label={label} hint={hint} error={error}>
      {({ id, describedBy, invalid }) => (
        <input
          id={id}
          aria-describedby={describedBy}
          aria-invalid={invalid || undefined}
          className={[styles.control, mono && styles.mono, className].filter(Boolean).join(' ')}
          {...input}
        />
      )}
    </Field>
  );
}

export function TextAreaField({ label, hint, error, mono, className, ...area }: Common & TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <Field label={label} hint={hint} error={error}>
      {({ id, describedBy, invalid }) => (
        <textarea
          id={id}
          aria-describedby={describedBy}
          aria-invalid={invalid || undefined}
          rows={4}
          className={[styles.control, styles.textarea, mono && styles.mono, className].filter(Boolean).join(' ')}
          {...area}
        />
      )}
    </Field>
  );
}

export function SelectField({
  label,
  hint,
  error,
  options,
  className,
  ...select
}: Common & SelectHTMLAttributes<HTMLSelectElement> & { options: readonly string[] }) {
  return (
    <Field label={label} hint={hint} error={error}>
      {({ id, describedBy, invalid }) => (
        <select
          id={id}
          aria-describedby={describedBy}
          aria-invalid={invalid || undefined}
          className={[styles.control, styles.select, className].filter(Boolean).join(' ')}
          {...select}
        >
          {options.map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
      )}
    </Field>
  );
}
