import { forwardRef, type SelectHTMLAttributes } from 'react';
import { ChevronDown, type LucideIcon } from './icons';
import styles from './Field.module.css';

interface SelectFieldProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  options: readonly { value: string; label: string }[];
  /** Shown in muted text while nothing is chosen. Adds an empty first option. */
  placeholder?: string;
  forceFocus?: boolean;
  /** Drawn at the end in place of the chevron (screen 3 shows a clock on the time range). */
  icon?: LucideIcon;
}

/** A dropdown that looks like Field with a chevron. Uses a native select so keyboard support is free. */
export const SelectField = forwardRef<HTMLSelectElement, SelectFieldProps>(function SelectField(
  { label, options, placeholder, forceFocus, icon, className, ...rest },
  ref,
) {
  const EndIcon = icon ?? ChevronDown;
  const classes = [styles.field, forceFocus ? styles.focus : '', className].filter(Boolean).join(' ');
  return (
    <div className={styles.wrap}>
      <div className={classes}>
        <select
          ref={ref}
          className={`${styles.input} ${styles.select} ${placeholder && !rest.value ? styles.placeholder : ''}`}
          aria-label={label}
          {...rest}
        >
          {placeholder !== undefined && <option value="">{placeholder}</option>}
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        <EndIcon size={18} aria-hidden="true" className={styles.icon} />
      </div>
    </div>
  );
});
