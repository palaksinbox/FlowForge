import type { ReactNode } from 'react';
import styles from './Segmented.module.css';

type Option<T extends string> = { value: T; label: string; icon?: ReactNode };

/** A two-or-three-way switch (radio group semantics). */
export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
  tone = 'light',
}: {
  label: string;
  value: T;
  options: Option<T>[];
  onChange: (value: T) => void;
  tone?: 'light' | 'chrome';
}) {
  return (
    <div role="radiogroup" aria-label={label} className={[styles.group, styles[tone]].join(' ')}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          className={styles.option}
          onClick={() => onChange(o.value)}
        >
          {o.icon}
          {o.label}
        </button>
      ))}
    </div>
  );
}
