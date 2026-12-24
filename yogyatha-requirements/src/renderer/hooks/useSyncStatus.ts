import { useEffect, useState } from 'react';
import type { SyncStatus } from '../../shared/types';

/** The shared-database state shown in the title bar. Starts from the current state, then follows updates. */
/** `enabled` is false until the app is open: before that the main process has no sync to ask. */
export function useSyncStatus(enabled = true): SyncStatus {
  const [status, setStatus] = useState<SyncStatus>({ kind: 'syncing' });

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    void window.api.sync.status().then((res) => {
      if (active && res.ok) setStatus(res.data);
    });
    const stop = window.api.sync.onStatus((s) => active && setStatus(s));
    return () => {
      active = false;
      stop();
    };
  }, [enabled]);

  return status;
}
