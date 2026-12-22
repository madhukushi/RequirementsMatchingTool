import type { AnchorHTMLAttributes } from 'react';
import type { LucideIcon } from './icons';
import styles from './NavItem.module.css';

interface NavItemProps extends AnchorHTMLAttributes<HTMLAnchorElement> {
  icon: LucideIcon;
  label: string;
  active?: boolean;
}

export function NavItem({ icon: Icon, label, active, className, ...rest }: NavItemProps) {
  const classes = [styles.item, active ? styles.active : '', className].filter(Boolean).join(' ');
  return (
    <a className={classes} aria-current={active ? 'page' : undefined} {...rest}>
      <Icon size={18} aria-hidden="true" />
      <span>{label}</span>
    </a>
  );
}
