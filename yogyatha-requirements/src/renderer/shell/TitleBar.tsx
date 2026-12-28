import { strings } from '../strings';
import { AiSearchBar } from './AiSearchBar';
import { SyncStatus, type SyncState } from './SyncStatus';
import styles from './TitleBar.module.css';

/** 48 px dark bar. Window buttons are drawn by Windows through titleBarOverlay, in the space on the right. */
interface TitleBarProps {
  sync: SyncState;
  onSyncDetails?: () => void;
  onAsk: (question: string) => void;
}

export function TitleBar({ sync, onSyncDetails, onAsk }: TitleBarProps) {
  return (
    <header className={styles.bar}>
      <div className={`${styles.title} text-body-strong`}>{strings.appName}</div>
      <div className={styles.search}>
        <AiSearchBar onAsk={onAsk} />
      </div>
      <div className={styles.sync}>
        <SyncStatus state={sync} {...(onSyncDetails ? { onDetails: onSyncDetails } : {})} />
      </div>
    </header>
  );
}
