import type { ButtonHTMLAttributes } from 'react';
import type { LucideIcon } from './icons';
import styles from './Button.module.css';

export type ButtonType = 'primary' | 'secondary' | 'quiet' | 'danger';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  type?: 'button' | 'submit' | 'reset';
  variant?: ButtonType;
  icon?: LucideIcon;
}

export function Button({
  variant = 'primary',
  icon: Icon,
  children,
  className,
  type = 'button',
  ...rest
}: ButtonProps) {
  const classes = [styles.button, styles[variant], className].filter(Boolean).join(' ');
  return (
    <button type={type} className={classes} {...rest}>
      {Icon && <Icon size={18} aria-hidden="true" />}
      {children}
    </button>
  );
}
