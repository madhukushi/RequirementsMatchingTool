import { strings } from '../strings';
import { AiSearchBar } from './AiSearchBar';
import { SyncStatus, type SyncState } from './SyncStatus';
import styles from './TitleBar.module.css';

/** 48 px dark bar. Window buttons are drawn by Windows through titleBarOverlay, in the space on the right. */
export function TitleBar({ sync, onSyncDetails }: { sync: SyncState; onSyncDetails?: () => void }) {
  return (
    <header className={styles.bar}>
      <div className={`${styles.title} text-body-strong`}>{strings.appName}</div>
      <div className={styles.search}>
        <AiSearchBar />
      </div>
      <div className={styles.sync}>
        <SyncStatus state={sync} {...(onSyncDetails ? { onDetails: onSyncDetails } : {})} />
      </div>
    </header>
  );
}
