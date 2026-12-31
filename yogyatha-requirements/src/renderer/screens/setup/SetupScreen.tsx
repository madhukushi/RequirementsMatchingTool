import { useState } from 'react';
import type { SetupStatus } from '../../../shared/ipc';
import { Button } from '../../components/Button';
import { Field } from '../../components/Field';
import { strings } from '../../strings';
import styles from './SetupScreen.module.css';

type Busy = 'signIn' | 'create' | 'connect' | 'retry' | null;

interface SetupScreenProps {
  status: SetupStatus;
  onStatus: (status: SetupStatus) => void;
}

/**
 * First-run wizard and the "sign in again" / "no access" screens (docs/07 decision 2). There is no Figma design for
 * these, so they use the standard card, field and button.
 */
export function SetupScreen({ status, onStatus }: SetupScreenProps) {
  const t = strings.setup;
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<string | null>(null);
  const [link, setLink] = useState('');

  async function run(
    kind: Exclude<Busy, null>,
    call: () => Promise<{ ok: true; data: SetupStatus } | { ok: false; message: string }>,
  ) {
    setBusy(kind);
    setError(null);
    try {
      const res = await call();
      if (res.ok) onStatus(res.data);
      else setError(res.message || t.failed);
    } catch {
      setError(t.failed);
    } finally {
      setBusy(null);
    }
  }

  const api = window.api.connection;
  const oneDrive = status.provider === 'oneDrive';
  const signIn = () =>
    void run('signIn', () => (oneDrive ? api.signInOneDrive() : api.signIn()));
  const signOut = async () => {
    const res = oneDrive ? await api.signOutOneDrive() : await api.signOut();
    if (res.ok) onStatus(res.data);
  };
  const cancel = () => void (oneDrive ? api.cancelOneDriveSignIn() : api.cancelSignIn());

  const signInBlock = (
    <>
      <Button disabled={busy !== null} onClick={signIn}>
        {oneDrive ? t.oneDriveSignInButton : t.signInButton}
      </Button>
      {busy === 'signIn' && (
        <p role="status" className={`${styles.hint} text-small`}>
          {t.waiting}{' '}
          <button type="button" className={styles.link} onClick={cancel}>
            {t.cancel}
          </button>
        </p>
      )}
    </>
  );

  let body;
  switch (status.stage) {
    case 'notConfigured':
      body = (
        <>
          <h1 className="text-title">{oneDrive ? t.oneDriveNotConfiguredTitle : t.notConfiguredTitle}</h1>
          <p>{oneDrive ? t.oneDriveNotConfiguredBody : t.notConfiguredBody}</p>
        </>
      );
      break;
    case 'signIn':
      body = (
        <>
          <h1 className="text-title">{t.signInTitle}</h1>
          <p>{t.signInBody}</p>
          {signInBlock}
        </>
      );
      break;
    case 'signInAgain':
      body = (
        <>
          <h1 className="text-title">{oneDrive ? t.oneDriveSignInAgainTitle : t.signInAgainTitle}</h1>
          <p>{status.message ?? (oneDrive ? t.oneDriveSignInAgainBody : t.signInAgainBody)}</p>
          {status.email && <p className="text-small">{t.signedInAs(status.email)}</p>}
          {signInBlock}
        </>
      );
      break;
    case 'noAccess':
      body = (
        <>
          <h1 className="text-title">{t.noAccessTitle}</h1>
          <p>{status.message}</p>
          <p className="text-small">{oneDrive ? t.oneDriveNoAccessHelp : t.noAccessHelp}</p>
          <div className={styles.row}>
            <Button disabled={busy !== null} onClick={() => void run('retry', () => api.retry())}>
              {t.tryAgain}
            </Button>
            <Button variant="secondary" onClick={() => void signOut()}>
              {oneDrive ? t.oneDriveOtherAccount : t.otherAccount}
            </Button>
          </div>
        </>
      );
      break;
    case 'chooseSheet':
      body = (
        <>
          <h1 className="text-title">{t.chooseTitle}</h1>
          <p>{t.chooseBody}</p>
          {status.email && (
            <p className="text-small">
              {t.signedInAs(status.email)}{' '}
              <button type="button" className={styles.link} onClick={() => void signOut()}>
                {oneDrive ? t.oneDriveOtherAccount : t.otherAccount}
              </button>
            </p>
          )}
          <section className={styles.option} aria-labelledby="create-title">
            <h2 id="create-title" className="text-heading">
              {t.createTitle}
            </h2>
            <p className="text-small">{t.createBody}</p>
            <Button disabled={busy !== null} onClick={() => void run('create', () => api.createSheet({}))}>
              {busy === 'create' ? t.creating : t.createButton}
            </Button>
          </section>
          <section className={styles.option} aria-labelledby="connect-title">
            <h2 id="connect-title" className="text-heading">
              {t.connectTitle}
            </h2>
            <p className="text-small">{t.connectBody}</p>
            <label htmlFor="sheet-link" className="text-small-strong">
              {t.connectLabel}
            </label>
            <Field
              id="sheet-link"
              label={t.connectLabel}
              value={link}
              placeholder={t.connectPlaceholder}
              autoComplete="off"
              onChange={(e) => setLink(e.target.value)}
            />
            <Button
              variant="secondary"
              disabled={busy !== null || link.trim() === ''}
              onClick={() => void run('connect', () => api.connectSheet({ link }))}
            >
              {busy === 'connect' ? t.connecting : t.connectButton}
            </Button>
          </section>
        </>
      );
      break;
    default:
      body = null;
  }

  return (
    <div className={styles.page}>
      <header className={styles.bar}>
        <span className="text-body-strong">{strings.appName}</span>
      </header>
      <main className={styles.main}>
        <div className={styles.card}>
          {body}
          {error && (
            <p role="alert" className={styles.error}>
              {error}
            </p>
          )}
        </div>
      </main>
    </div>
  );
}
