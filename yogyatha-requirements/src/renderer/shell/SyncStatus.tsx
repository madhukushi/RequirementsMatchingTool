import { Cloud, CloudOff, RefreshCw, TriangleAlert } from '../components/icons';
import type { SyncStatus } from '../../shared/types';
import { strings } from '../strings';
import styles from './SyncStatus.module.css';

export type SyncState = SyncStatus;

export function syncText(state: SyncState): string {
  switch (state.kind) {
    case 'upToDate':
      return strings.sync.upToDate;
    case 'syncing':
      return strings.sync.syncing;
    case 'offline':
      return strings.sync.offline(state.waiting);
    case 'problem':
      return strings.sync.problem;
  }
}

const icons = { upToDate: Cloud, syncing: RefreshCw, offline: CloudOff, problem: TriangleAlert } as const;

/** With `onDetails`, a problem or an offline state can be clicked to see why ("Sync problem, tap for details"). */
export function SyncStatus({ state, onDetails }: { state: SyncState; onDetails?: () => void }) {
  const Icon = icons[state.kind];
  const content = (
    <>
      <Icon size={18} aria-hidden="true" />
      <span>{syncText(state)}</span>
    </>
  );
  const clickable = onDetails && (state.kind === 'problem' || state.kind === 'offline');
  return (
    <div className={`${styles.status} text-small`} role="status">
      {clickable ? (
        <button type="button" className={styles.button} onClick={onDetails}>
          {content}
        </button>
      ) : (
        content
      )}
    </div>
  );
}
