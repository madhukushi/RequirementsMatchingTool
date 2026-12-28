import { forwardRef, useId, type TextareaHTMLAttributes } from 'react';
import styles from './Field.module.css';

interface TextAreaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string;
  error?: string;
}

/** A multi-line field with the same border, focus and error look as Field. */
export const TextArea = forwardRef<HTMLTextAreaElement, TextAreaProps>(function TextArea(
  { label, error, className, rows = 2, ...rest },
  ref,
) {
  const errorId = `${useId()}-error`;
  const classes = [styles.field, styles.textarea, error ? styles.error : '', className]
    .filter(Boolean)
    .join(' ');
  return (
    <div className={styles.wrap}>
      <div className={classes}>
        <textarea
          ref={ref}
          rows={rows}
          className={styles.input}
          aria-label={label}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          {...rest}
        />
      </div>
      {error && (
        <p id={errorId} className={styles.message} role="alert">
          {error}
        </p>
      )}
    </div>
  );
});
