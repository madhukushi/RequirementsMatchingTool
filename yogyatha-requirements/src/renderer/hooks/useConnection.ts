import { useCallback, useEffect, useRef, useState } from 'react';
import type { SetupStatus } from '../../shared/ipc';

/** The app opens on sample data (demo) or on the shared Sheet (ready). Every other stage shows the set-up screens. */
export const isOpen = (s: SetupStatus | null): boolean => s?.stage === 'demo' || s?.stage === 'ready';

/**
 * Where the sign-in and the shared Sheet stand. The main process can only serve the app's data once they are done,
 * so when the set-up finishes the window reloads and the app starts normally.
 */
export function useConnection(): {
  status: SetupStatus | null;
  failed: boolean;
  set: (s: SetupStatus) => void;
} {
  const [status, setStatus] = useState<SetupStatus | null>(null);
  const [failed, setFailed] = useState(false);
  const startedOpen = useRef<boolean | null>(null);

  const set = useCallback((next: SetupStatus) => {
    if (startedOpen.current === null) startedOpen.current = isOpen(next);
    // The app was never opened in this window, so its data service did not exist. Start it fresh.
    else if (!startedOpen.current && isOpen(next)) {
      window.location.reload();
      return;
    }
    setStatus(next);
  }, []);

  useEffect(() => {
    let active = true;
    void window.api.connection.status().then((res) => {
      if (!active) return;
      if (res.ok) set(res.data);
      else setFailed(true);
    });
    const stop = window.api.connection.onChanged((s) => active && set(s));
    return () => {
      active = false;
      stop();
    };
  }, [set]);

  return { status, failed, set };
}
