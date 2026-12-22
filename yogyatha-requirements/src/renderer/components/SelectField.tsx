import { forwardRef, type SelectHTMLAttributes } from 'react';
import { ChevronDown } from './icons';
import styles from './Field.module.css';

interface SelectFieldProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  options: readonly { value: string; label: string }[];
  forceFocus?: boolean;
}

/** A dropdown that looks like Field with a chevron. Uses a native select so keyboard support is free. */
export const SelectField = forwardRef<HTMLSelectElement, SelectFieldProps>(function SelectField(
  { label, options, forceFocus, className, ...rest },
  ref,
) {
  const classes = [styles.field, forceFocus ? styles.focus : '', className].filter(Boolean).join(' ');
  return (
    <div className={styles.wrap}>
      <div className={classes}>
        <select ref={ref} className={`${styles.input} ${styles.select}`} aria-label={label} {...rest}>
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        <ChevronDown size={18} aria-hidden="true" className={styles.icon} />
      </div>
    </div>
  );
});
