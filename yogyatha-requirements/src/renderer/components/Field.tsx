import { forwardRef, useId, type InputHTMLAttributes } from 'react';
import type { LucideIcon } from './icons';
import styles from './Field.module.css';

export interface FieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'size'> {
  /** Visible label text is rendered by the form row; this is the accessible name when there is none. */
  label?: string;
  icon?: LucideIcon;
  error?: string;
  /** Forces the look of the Focus state (for the /design page). */
  forceFocus?: boolean;
}

export const Field = forwardRef<HTMLInputElement, FieldProps>(function Field(
  { label, icon: Icon, error, forceFocus, className, id, ...rest },
  ref,
) {
  const autoId = useId();
  const errorId = `${autoId}-error`;
  const classes = [styles.field, error ? styles.error : '', forceFocus ? styles.focus : '', className]
    .filter(Boolean)
    .join(' ');
  return (
    <div className={styles.wrap}>
      <div className={classes}>
        <input
          ref={ref}
          id={id}
          className={styles.input}
          aria-label={rest['aria-labelledby'] ? undefined : label}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          {...rest}
        />
        {Icon && <Icon size={18} aria-hidden="true" className={styles.icon} />}
      </div>
      {error && (
        <p id={errorId} className={styles.message} role="alert">
          {error}
        </p>
      )}
    </div>
  );
});
