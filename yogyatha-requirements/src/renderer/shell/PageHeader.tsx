import { useEffect, type ReactNode } from 'react';
import { strings } from '../strings';
import styles from './PageHeader.module.css';

interface PageHeaderProps {
  title: string;
  subtitle?: string;
  /** Tags shown right after the title, for example the party. */
  badges?: ReactNode;
  actions?: ReactNode;
  /** Below the title row and inside the header, for example the tabs of Form settings. */
  footer?: ReactNode;
}

export function PageHeader({ title, subtitle, badges, actions, footer }: PageHeaderProps) {
  // The name Windows shows on the taskbar, and what a screen reader says when the page changes.
  useEffect(() => {
    document.title = strings.windowTitle(title);
  }, [title]);

  return (
    <div className={styles.header}>
      <div className={styles.row}>
        <div>
          <div className={styles.titleRow}>
            <h1 className="text-title">{title}</h1>
            {badges}
          </div>
          {subtitle && <p className={`${styles.subtitle} text-small`}>{subtitle}</p>}
        </div>
        {actions && <div className={styles.actions}>{actions}</div>}
      </div>
      {footer && <div className={styles.footer}>{footer}</div>}
    </div>
  );
}
