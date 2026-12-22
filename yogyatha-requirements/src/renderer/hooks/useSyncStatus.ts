import { useEffect, useState } from 'react';
import type { SyncStatus } from '../../shared/types';

/** The shared-database state shown in the title bar. Starts from the current state, then follows updates. */
export function useSyncStatus(): SyncStatus {
  const [status, setStatus] = useState<SyncStatus>({ kind: 'syncing' });

  useEffect(() => {
    let active = true;
    void window.api.sync.status().then((res) => {
      if (active && res.ok) setStatus(res.data);
    });
    const stop = window.api.sync.onStatus((s) => active && setStatus(s));
    return () => {
      active = false;
      stop();
    };
  }, []);

  return status;
}
