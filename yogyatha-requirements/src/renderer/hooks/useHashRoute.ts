import { useCallback, useEffect, useState } from 'react';

function currentPath(): string {
  const hash = window.location.hash.replace(/^#/, '');
  return hash.startsWith('/') ? hash : '';
}

/** Tiny hash router. Hash routes work from file:// in the packaged app, so no extra library is needed. */
export function useHashRoute(): [string, (path: string, options?: { replace?: boolean }) => void] {
  const [path, setPath] = useState(currentPath);

  useEffect(() => {
    const onChange = () => setPath(currentPath());
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);

  const navigate = useCallback((next: string, options?: { replace?: boolean }) => {
    // replace: the back button skips this step (used after a new record gets its own address).
    if (options?.replace) window.location.replace(`#${next}`);
    else window.location.hash = next;
  }, []);

  return [path, navigate];
}
