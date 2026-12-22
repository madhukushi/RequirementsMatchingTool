import type { ReactNode } from 'react';
import type { SessionUser } from '../state/session';
import { LeftNav } from './LeftNav';
import { TitleBar } from './TitleBar';
import type { SyncState } from './SyncStatus';
import styles from './AppShell.module.css';

interface AppShellProps {
  path: string;
  user: SessionUser;
  sync: SyncState;
  onNavigate: (path: string) => void;
  children: ReactNode;
}

export function AppShell({ path, user, sync, onNavigate, children }: AppShellProps) {
  return (
    <div className={styles.shell}>
      <TitleBar sync={sync} />
      <LeftNav path={path} user={user} onNavigate={onNavigate} />
      <main className={styles.main}>{children}</main>
    </div>
  );
}
