import { forwardRef, useId, type InputHTMLAttributes } from 'react';
import type { LucideIcon } from './icons';
import styles from './Field.module.css';

export interface FieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'size'> {
  /** Visible label text is rendered by the form row; this is the accessible name when there is none. */
  label?: string;
  icon?: LucideIcon;
  /** Text inside the field before the value, for example "Asking". */
  prefix?: string;
  /** Text inside the field right after the value, for example "sq ft land". */
  suffix?: string;
  error?: string;
  /** Forces the look of the Focus state (for the /design page). */
  forceFocus?: boolean;
}

export const Field = forwardRef<HTMLInputElement, FieldProps>(function Field(
  { label, icon: Icon, prefix, suffix, error, forceFocus, className, id, ...rest },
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
        {prefix && <span className={styles.affix}>{prefix}</span>}
        <input
          ref={ref}
          id={id}
          className={`${styles.input} ${suffix ? styles.fit : ''}`}
          aria-label={rest['aria-labelledby'] ? undefined : label}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          {...rest}
        />
        {suffix && <span className={`${styles.affix} ${styles.suffix}`}>{suffix}</span>}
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
