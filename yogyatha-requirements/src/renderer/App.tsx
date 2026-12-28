import { useEffect } from 'react';
import { Button } from './components/Button';
import { AppShell } from './shell/AppShell';
import { FormSettingsScreen } from './screens/admin/FormSettingsScreen';
import { AskAiScreen } from './screens/ask-ai/AskAiScreen';
import { DesignScreen } from './screens/design/DesignScreen';
import { FilesSyncScreen } from './screens/files-sync/FilesSyncScreen';
import { SetupScreen } from './screens/setup/SetupScreen';
import { MatchesScreen } from './screens/matches/MatchesScreen';
import { WorkflowScreen } from './screens/workflow/WorkflowScreen';
import { PlaceholderScreen } from './screens/placeholder/PlaceholderScreen';
import { RequirementScreen } from './screens/requirement/RequirementScreen';
import { RequirementsScreen } from './screens/requirements/RequirementsScreen';
import { useHashRoute } from './hooks/useHashRoute';
import { isOpen, useConnection } from './hooks/useConnection';
import { useSyncStatus } from './hooks/useSyncStatus';
import { useSession } from './state/session';
import {
  askPath,
  defaultPath,
  designPath,
  findRoute,
  matchesIdFromPath,
  newPath,
  recordIdFromPath,
} from './routes';
import { strings } from './strings';
import styles from './App.module.css';

export function App() {
  const { status, user, demo, error, load } = useSession();
  const [path, navigate] = useHashRoute();
  const connection = useConnection();
  const open = isOpen(connection.status);
  const sync = useSyncStatus(open);

  useEffect(() => {
    if (open) void load();
  }, [open, load]);

  const route = findRoute(path);
  const isDesign = path === designPath;
  // Staff cannot open admin screens. The main process enforces this again on every admin call.
  const blocked = route?.adminOnly === true && user?.role !== 'admin';
  const recordId = recordIdFromPath(path);
  const isForm = path === newPath || recordId !== undefined;
  const matchId = matchesIdFromPath(path);
  const unknown = !isDesign && !route && !isForm && matchId === undefined;

  useEffect(() => {
    if (status === 'ready' && (blocked || unknown)) navigate(defaultPath);
  }, [status, blocked, unknown, navigate]);

  if (connection.failed) {
    return (
      <div className={styles.center} role="alert">
        <h1 className="text-title">{strings.app.errorTitle}</h1>
        <p>{strings.app.errorBody}</p>
      </div>
    );
  }

  // Before the app can open: sign in, choose the shared Sheet, sign in again, or no access.
  if (connection.status && !open) {
    return <SetupScreen status={connection.status} onStatus={connection.set} />;
  }

  if (status === 'loading' || (!connection.status && !connection.failed)) {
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
    <AppShell path={path} user={user} sync={sync} demo={demo} onNavigate={navigate}>
      {isDesign ? (
        <DesignScreen />
      ) : isForm ? (
        <RequirementScreen key={recordId ?? 'new'} id={recordId} me={user} navigate={navigate} />
      ) : matchId !== undefined || route?.path === '/matches' ? (
        <MatchesScreen
          key={matchId ?? 'choose'}
          {...(matchId ? { requirementId: matchId } : {})}
          navigate={navigate}
        />
      ) : route?.path === '/requirements' ? (
        <RequirementsScreen me={user} navigate={navigate} />
      ) : route?.path === '/workflow' ? (
        <WorkflowScreen navigate={navigate} />
      ) : route?.path === askPath ? (
        <AskAiScreen navigate={navigate} />
      ) : route?.path === '/admin/form-settings' && !blocked ? (
        <FormSettingsScreen />
      ) : route?.path === '/files-sync' && !blocked ? (
        <FilesSyncScreen isAdmin={user.role === 'admin'} />
      ) : route && !blocked ? (
        <PlaceholderScreen route={route} />
      ) : null}
    </AppShell>
  );
}
