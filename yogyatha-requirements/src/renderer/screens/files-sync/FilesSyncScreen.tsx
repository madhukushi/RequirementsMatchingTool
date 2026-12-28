import { useCallback, useEffect, useState } from 'react';
import type { FilesOverview } from '../../../shared/ipc';
import type { ComputerInfo } from '../../../shared/types';
import { Button } from '../../components/Button';
import { FileTag, type FileType } from '../../components/FileTag';
import type { Column } from '../../components/Table';
import { Table } from '../../components/Table';
import { Monitor, Plus, RefreshCw } from '../../components/icons';
import { PageHeader } from '../../shell/PageHeader';
import { strings } from '../../strings';
import { AddComputerDialog } from './AddComputerDialog';
import { AiCard } from './AiCard';
import { FoldersDialog } from './FoldersDialog';
import styles from './FilesSyncScreen.module.css';

const t = strings.files;
const onlineWithinMs = 10 * 60_000;

const clock = (iso: string): string =>
  new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

/** "yesterday", or the date for anything older. */
function sinceText(iso: string, now: Date): string {
  const then = new Date(iso);
  const days = Math.floor((startOfDay(now) - startOfDay(then)) / 86_400_000);
  if (days <= 0) return clock(iso);
  if (days === 1) return t.yesterday;
  return then.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}
const startOfDay = (d: Date): number => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

interface Props {
  /** Admin only: leaving the sample data for Google. */
  isAdmin: boolean;
  /** For tests. */
  now?: () => Date;
}

/** Screen 6: where records are saved, and the computers that use them. */
export function FilesSyncScreen({ isAdmin, now = () => new Date() }: Props) {
  const [data, setData] = useState<FilesOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [testing, setTesting] = useState(false);
  const [test, setTest] = useState<{ ok: boolean; text: string } | null>(null);
  const [adding, setAdding] = useState(false);
  const [choosingFolders, setChoosingFolders] = useState(false);

  const load = useCallback(async () => {
    const res = await window.api.files.overview();
    if (res.ok) {
      setData(res.data);
      setError(null);
    } else setError(res.message || t.loadFailed);
  }, []);

  useEffect(() => {
    let active = true;
    void window.api.files.overview().then((res) => {
      if (!active) return;
      if (res.ok) setData(res.data);
      else setError(res.message || t.loadFailed);
    });
    // The list of computers changes as the others sync, so it is read again when this computer's sync ends.
    const stop = window.api.sync.onStatus((s) => {
      if (active && s.kind !== 'syncing') void load();
    });
    return () => {
      active = false;
      stop();
    };
  }, [load]);

  async function syncNow() {
    setSyncing(true);
    await window.api.sync.syncNow();
    await load();
    setSyncing(false);
  }

  async function testConnection() {
    setTesting(true);
    setTest(null);
    const res = await window.api.files.test();
    setTesting(false);
    if (!res.ok) setTest({ ok: false, text: t.testFailed(res.message) });
    else
      setTest(
        res.data.ok
          ? { ok: true, text: t.testOk }
          : { ok: false, text: t.testFailed(res.data.message ?? '') },
      );
  }

  async function connectGoogle() {
    await window.api.connection.useGoogle();
  }

  const columns: Column<ComputerInfo>[] = [
    {
      key: 'name',
      header: t.colComputer,
      className: styles.colName,
      render: (c) => (
        <span className={styles.name}>
          <Monitor size={20} aria-hidden="true" />
          <span className="text-body-strong">{c.name}</span>
          {data && c.id === data.thisComputer && (
            <span className={`${styles.me} text-small`}>{t.thisComputer}</span>
          )}
        </span>
      ),
    },
    {
      key: 'folders',
      header: t.colFolders,
      className: styles.colFolders,
      render: (c) =>
        c.folders.length ? c.folders.join(', ') : <span className={styles.muted}>{t.noFolders}</span>,
    },
    {
      key: 'types',
      header: t.colTypes,
      className: styles.colTypes,
      render: (c) => (
        <span className={styles.tags}>
          {c.fileTypes.map((type) => (
            <FileTag key={type} type={type as FileType} />
          ))}
        </span>
      ),
    },
    { key: 'files', header: t.colFiles, className: styles.colFiles, render: (c) => c.fileCount },
    {
      key: 'status',
      header: t.colStatus,
      className: styles.colStatus,
      render: (c) => {
        const current = now();
        const on = current.getTime() - new Date(c.lastSeen).getTime() < onlineWithinMs;
        return on ? (
          <span className={styles.on}>{t.on(clock(c.lastSeen))}</span>
        ) : (
          <span className={styles.off}>{t.offSince(sinceText(c.lastSeen, current))}</span>
        );
      },
    },
    {
      key: 'change',
      header: t.changeFolders,
      hideHeader: true,
      className: styles.colAction,
      // Only an admin changes folders, and only on the computer they are using.
      render: (c) =>
        isAdmin && data && c.id === data.thisComputer ? (
          <button type="button" className={styles.linkButton} onClick={() => setChoosingFolders(true)}>
            {t.changeFolders}
          </button>
        ) : null,
    },
  ];

  const total = data?.computers.reduce((n, c) => n + c.fileCount, 0) ?? 0;
  const google = data?.kind === 'googleSheet';

  return (
    <>
      <PageHeader
        title={t.title}
        subtitle={t.subtitle}
        actions={
          <Button variant="secondary" icon={RefreshCw} disabled={syncing} onClick={() => void syncNow()}>
            {syncing ? t.syncing : t.syncNow}
          </Button>
        }
      />
      <div className={styles.content}>
        {error && (
          <div role="alert" className={styles.error}>
            <p>{error}</p>
            <Button variant="secondary" onClick={() => void load()}>
              {strings.app.tryAgain}
            </Button>
          </div>
        )}
        {!data && !error && <p role="status">{strings.app.loading}</p>}
        {data && (
          <>
            <section className={styles.card} aria-labelledby="db-title">
              <div className={styles.cardHead}>
                <h2 id="db-title" className="text-heading">
                  {t.database}
                </h2>
                {google && (
                  <Button variant="quiet" disabled={testing} onClick={() => void testConnection()}>
                    {testing ? t.testing : t.testConnection}
                  </Button>
                )}
              </div>
              <div className={styles.choices} role="radiogroup" aria-label={t.group}>
                <div
                  role="radio"
                  aria-checked={google}
                  tabIndex={google ? 0 : -1}
                  className={`${styles.choice} ${google ? styles.chosen : ''}`}
                >
                  <span className={styles.dot} aria-hidden="true" />
                  <span>
                    <span className="text-body-strong">{t.sheet}</span>
                    <span className={`${styles.help} text-small`}>{t.sheetHelp}</span>
                  </span>
                </div>
                <div
                  role="radio"
                  aria-checked={false}
                  aria-disabled="true"
                  className={`${styles.choice} ${styles.soon}`}
                >
                  <span className={styles.dot} aria-hidden="true" />
                  <span>
                    <span className="text-body-strong">{t.drive}</span>
                    <span className={`${styles.help} text-small`}>{t.driveHelp}</span>
                    <span className={`${styles.badge} text-small-strong`}>{t.comingSoon}</span>
                  </span>
                </div>
                <div
                  role="radio"
                  aria-checked={false}
                  aria-disabled="true"
                  className={`${styles.choice} ${styles.soon}`}
                >
                  <span className={styles.dot} aria-hidden="true" />
                  <span>
                    <span className="text-body-strong">{t.oneDrive}</span>
                    <span className={`${styles.help} text-small`}>{t.oneDriveHelp}</span>
                    <span className={`${styles.badge} text-small-strong`}>{t.comingSoon}</span>
                  </span>
                </div>
              </div>
              {google && data.email && (
                <p className={`${styles.note} text-small`}>{t.connectedAs(data.email)}</p>
              )}
              {data.demo && (
                <div className={styles.demo}>
                  <p className="text-small">{t.demoNote}</p>
                  {isAdmin && (
                    <Button variant="secondary" onClick={() => void connectGoogle()}>
                      {t.connectGoogle}
                    </Button>
                  )}
                </div>
              )}
              {test && (
                <p role="status" className={`${styles.test} ${test.ok ? styles.on : styles.off} text-small`}>
                  {test.text}
                </p>
              )}
            </section>

            <section className={styles.card} aria-labelledby="pc-title">
              <div className={styles.cardHead}>
                <div>
                  <h2 id="pc-title" className="text-heading">
                    {t.computers}
                  </h2>
                  <p className={`${styles.help} text-small`}>{t.computersHelp}</p>
                </div>
                <Button variant="secondary" icon={Plus} onClick={() => setAdding(true)}>
                  {t.addComputer}
                </Button>
              </div>
              {data.offline && <p className={`${styles.note} text-small`}>{t.offlineList}</p>}
              <Table
                columns={columns}
                rows={data.computers}
                rowKey={(c) => c.id}
                caption={t.computers}
                empty={t.empty}
              />
            </section>
            <AiCard isAdmin={isAdmin} />
            <p className={`${styles.total} text-small`}>{t.total(total)}</p>
          </>
        )}
      </div>
      {isAdmin && (
        <FoldersDialog
          open={choosingFolders}
          onClose={() => setChoosingFolders(false)}
          onChanged={() => void load()}
        />
      )}
      <AddComputerDialog open={adding} sheetUrl={data?.sheetUrl ?? null} onClose={() => setAdding(false)} />
    </>
  );
}
