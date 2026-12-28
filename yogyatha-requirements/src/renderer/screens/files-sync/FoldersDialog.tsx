import { useEffect, useState } from 'react';
import type { IndexOverview, IndexProgress } from '../../../shared/files';
import { Button } from '../../components/Button';
import { Dialog } from '../../components/Dialog';
import { FolderOpen, Plus, RefreshCw, Trash2 } from '../../components/icons';
import { strings } from '../../strings';
import styles from './FoldersDialog.module.css';

const t = strings.files.folders;

interface Props {
  open: boolean;
  onClose: () => void;
  /** Called after the folders or the counts change, so the table behind can show them. */
  onChanged: () => void;
}

function progressText(p: IndexProgress, hasFolders: boolean): string {
  if (p.state === 'scanning') return t.scanning;
  if (p.state === 'indexing') return t.indexing(p.indexed, p.waiting);
  if (p.state === 'paused') return t.paused(p.waiting);
  return hasFolders ? t.idle(p.indexed) : t.idleNone;
}

/** Admin only: which folders on this computer AI may read, with the progress of reading them. */
export function FoldersDialog({ open, onClose, onChanged }: Props) {
  const [overview, setOverview] = useState<IndexOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    let active = true;
    void window.api.index.overview().then((res) => {
      if (!active) return;
      if (res.ok) setOverview(res.data);
      else setError(res.message || t.failed);
    });
    const stop = window.api.index.onProgress((progress) => {
      if (active) setOverview((o) => (o ? { ...o, progress, fileCount: progress.indexed } : o));
      // The count beside each folder is only sent with the whole overview, so it is read again when the reading ends.
      if (progress.state === 'idle') {
        void window.api.index.overview().then((res) => {
          if (active && res.ok) setOverview(res.data);
        });
      }
    });
    return () => {
      active = false;
      stop();
    };
  }, [open]);

  async function run(action: () => ReturnType<typeof window.api.index.chooseFolder>) {
    setBusy(true);
    setError(null);
    const res = await action();
    setBusy(false);
    if (!res.ok) {
      setError(res.message || t.failed);
      return;
    }
    if (res.data) setOverview(res.data);
    onChanged();
  }

  async function close() {
    onChanged();
    onClose();
  }

  const progress = overview?.progress;
  const hasFolders = (overview?.folders.length ?? 0) > 0;

  return (
    <Dialog
      open={open}
      wide
      title={overview && !overview.consented ? t.consentTitle : t.title}
      onClose={() => void close()}
      closeLabel={strings.common.close}
      actions={
        overview && !overview.consented ? (
          <>
            <Button variant="secondary" onClick={() => void close()}>
              {strings.common.cancel}
            </Button>
            <Button disabled={busy} onClick={() => void run(() => window.api.index.acceptConsent())}>
              {t.consentAccept}
            </Button>
          </>
        ) : (
          <Button variant="secondary" onClick={() => void close()}>
            {strings.common.close}
          </Button>
        )
      }
    >
      {error && (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      )}
      {!overview && !error && <p role="status">{strings.app.loading}</p>}
      {overview && !overview.consented && <p>{t.consent}</p>}
      {overview && overview.consented && progress && (
        <div className={styles.body}>
          <p className="text-small">{t.intro}</p>
          {hasFolders ? (
            <ul className={styles.list} aria-label={t.title}>
              {overview.folders.map((f) => (
                <li key={f.id} className={styles.item}>
                  <FolderOpen size={20} aria-hidden="true" />
                  <span className={styles.path}>{f.path}</span>
                  <span className={`${styles.count} text-small`}>{t.fileCount(f.fileCount)}</span>
                  <Button
                    variant="quiet"
                    icon={Trash2}
                    aria-label={t.remove(f.path)}
                    disabled={busy}
                    onClick={() => void run(() => window.api.index.removeFolder(f.id))}
                  />
                </li>
              ))}
            </ul>
          ) : (
            <p className={styles.muted}>{t.none}</p>
          )}
          <div>
            <Button
              variant="secondary"
              icon={Plus}
              disabled={busy}
              onClick={() => void run(() => window.api.index.chooseFolder())}
            >
              {t.add}
            </Button>
          </div>
          <p role="status" className={styles.progress}>
            {progressText(progress, hasFolders)}
          </p>
          {progress.needsOcr > 0 && <p className="text-small">{t.needsOcr(progress.needsOcr)}</p>}
          {progress.unreadable > 0 && <p className="text-small">{t.unreadable(progress.unreadable)}</p>}
          {progress.tooBig > 0 && <p className="text-small">{t.tooBig(progress.tooBig)}</p>}
          {hasFolders && (
            <div className={styles.row}>
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() => void run(() => window.api.index.setPaused(progress.state !== 'paused'))}
              >
                {progress.state === 'paused' ? t.resume : t.pause}
              </Button>
              <Button
                variant="quiet"
                icon={RefreshCw}
                disabled={busy}
                onClick={() => void run(() => window.api.index.readAgain())}
              >
                {t.readAgain}
              </Button>
            </div>
          )}
        </div>
      )}
    </Dialog>
  );
}
