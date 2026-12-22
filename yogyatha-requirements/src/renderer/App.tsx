import { useEffect } from 'react';
import { Button } from './components/Button';
import { AppShell } from './shell/AppShell';
import { DesignScreen } from './screens/design/DesignScreen';
import { PlaceholderScreen } from './screens/placeholder/PlaceholderScreen';
import { useHashRoute } from './hooks/useHashRoute';
import { useSyncStatus } from './hooks/useSyncStatus';
import { useSession } from './state/session';
import { defaultPath, designPath, findRoute } from './routes';
import { strings } from './strings';
import styles from './App.module.css';

export function App() {
  const { status, user, error, load } = useSession();
  const [path, navigate] = useHashRoute();
  const sync = useSyncStatus();

  useEffect(() => {
    void load();
  }, [load]);

  const route = findRoute(path);
  const isDesign = path === designPath;
  // Staff cannot open admin screens. The main process enforces this again on every admin call.
  const blocked = route?.adminOnly === true && user?.role !== 'admin';
  const unknown = !isDesign && !route;

  useEffect(() => {
    if (status === 'ready' && (blocked || unknown)) navigate(defaultPath);
  }, [status, blocked, unknown, navigate]);

  if (status === 'loading') {
    return (
      <div className={styles.center} role="status">
        {strings.app.loading}
      </div>
    );
  }

  if (status === 'error' || status === 'signedOut' || !user) {
    return (
      <div className={styles.center} role="alert">
        <h1 className="text-title">
          {status === 'signedOut' ? strings.app.signedOutTitle : strings.app.errorTitle}
        </h1>
        <p>{status === 'signedOut' ? strings.app.signedOutBody : (error ?? strings.app.errorBody)}</p>
        <Button onClick={() => void load()}>{strings.app.tryAgain}</Button>
      </div>
    );
  }

  return (
    <AppShell path={path} user={user} sync={sync} onNavigate={navigate}>
      {isDesign ? <DesignScreen /> : route && !blocked ? <PlaceholderScreen route={route} /> : null}
    </AppShell>
  );
}
