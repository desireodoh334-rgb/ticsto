import { useId } from 'react';
import styles from './Field.module.css';

// Label + input/select + hint + error. The error has an icon and text, and is
// linked to the control with aria-describedby, so it isn't conveyed by red alone.
export default function Field({ label, error, hint, as = 'input', children, ...controlProps }) {
  const id = useId();
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const Control = as;

  return (
    <div className={styles.field}>
      <label htmlFor={id} className={styles.label}>
        {label}
      </label>
      {hint && (
        <p id={hintId} className={styles.hint}>
          {hint}
        </p>
      )}
      <Control
        id={id}
        className={`${styles.control} ${error ? styles.invalid : ''}`}
        aria-invalid={error ? true : undefined}
        aria-describedby={[hintId, errorId].filter(Boolean).join(' ') || undefined}
        {...controlProps}
      >
        {children}
      </Control>
      {error && (
        <p id={errorId} className={styles.error}>
          <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            <circle cx="12" cy="12" r="10" />
            <path d="M12 7v6M12 16.5v.01" />
          </svg>
          {error}
        </p>
      )}
    </div>
  );
}
