import { useState, type ReactNode } from 'react';
import { SyncDetailsDialog } from '../screens/sync/SyncDetailsDialog';
import { askPath } from '../routes';
import { useAsk } from '../state/ask';
import type { SessionUser } from '../state/session';
import { strings } from '../strings';
import { LeftNav } from './LeftNav';
import { TitleBar } from './TitleBar';
import type { SyncState } from './SyncStatus';
import styles from './AppShell.module.css';

interface AppShellProps {
  path: string;
  user: SessionUser;
  sync: SyncState;
  /** Sample data that is not shared: a banner says so, so no real customer is entered by mistake. */
  demo?: boolean;
  onNavigate: (path: string) => void;
  children: ReactNode;
}

export function AppShell({ path, user, sync, demo, onNavigate, children }: AppShellProps) {
  const [details, setDetails] = useState(false);
  const ask = useAsk((s) => s.ask);
  return (
    <div className={styles.shell}>
      <TitleBar
        sync={sync}
        onSyncDetails={() => setDetails(true)}
        onAsk={(question) => {
          onNavigate(askPath);
          void ask(question);
        }}
      />
      <LeftNav path={path} user={user} onNavigate={onNavigate} />
      <main className={styles.main}>
        {demo && (
          <p role="note" className={`${styles.demo} text-small-strong`}>
            {strings.app.demoBanner}
          </p>
        )}
        {children}
      </main>
      <SyncDetailsDialog open={details} sync={sync} onClose={() => setDetails(false)} />
    </div>
  );
}
