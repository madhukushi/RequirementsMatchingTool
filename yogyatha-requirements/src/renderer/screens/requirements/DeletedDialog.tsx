import { useEffect, useState } from 'react';
import type { DeletedRequirement, RecentImport } from '../../../shared/ipc';
import { Button } from '../../components/Button';
import { Dialog } from '../../components/Dialog';
import { PartyTag } from '../../components/PartyTag';
import { strings } from '../../strings';
import { shortDate } from '../requirement/formatting';
import styles from './DeletedDialog.module.css';

interface DeletedDialogProps {
  open: boolean;
  onClose: () => void;
  /** Called after a record is restored, so the list can reload. */
  onRestored: (name: string) => void;
  /** Called after an import is undone, with how many records it removed. */
  onImportUndone: (count: number) => void;
  userName: ReadonlyMap<string, string>;
}

/** Admin only. Deleted records, kept for 30 days, each with a Restore button. No Figma design: built from existing parts. */
export function DeletedDialog(props: DeletedDialogProps) {
  // Mounted only while open, so the list is read fresh each time.
  return props.open ? <DeletedBody {...props} /> : null;
}

function DeletedBody({ onClose, onRestored, onImportUndone, userName }: DeletedDialogProps) {
  const [items, setItems] = useState<DeletedRequirement[] | null>(null);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState('');
  const [imports, setImports] = useState<RecentImport[]>([]);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let active = true;
    void Promise.all([window.api.requirements.listDeleted(), window.api.requirements.recentImports()]).then(
      ([deleted, recent]) => {
        if (!active) return;
        if (deleted.ok) setItems(deleted.data);
        else setError(strings.recycle.loadFailed);
        setImports(recent.ok ? recent.data : []);
      },
    );
    return () => {
      active = false;
    };
  }, [reload]);

  async function undoImport(item: RecentImport) {
    setBusyId(item.importId);
    const res = await window.api.requirements.undoImport(item.importId);
    setBusyId('');
    if (!res.ok) {
      setError(res.message || strings.import.undoFailed);
      return;
    }
    setError('');
    setReload((n) => n + 1);
    onImportUndone(res.data);
  }

  async function restore(item: DeletedRequirement) {
    setBusyId(item.requirement.id);
    const res = await window.api.requirements.restore(item.requirement.id);
    setBusyId('');
    if (!res.ok) {
      setError(strings.recycle.restoreFailed);
      return;
    }
    setError('');
    setItems((rows) => rows?.filter((r) => r.requirement.id !== item.requirement.id) ?? null);
    onRestored(item.requirement.name);
  }

  return (
    <Dialog
      open
      title={strings.recycle.title}
      onClose={onClose}
      wide
      actions={
        <Button variant="secondary" onClick={onClose}>
          {strings.common.close}
        </Button>
      }
    >
      {imports.length > 0 && (
        <section aria-label={strings.recycle.importsTitle}>
          <p className="text-body-strong">{strings.recycle.importsTitle}</p>
          <p className={styles.intro}>{strings.recycle.importsBody}</p>
          <ul className={styles.list}>
            {imports.map((i) => (
              <li key={i.importId} className={styles.row}>
                <div className={styles.who}>
                  <span className="text-body-strong">
                    {strings.recycle.importRow(i.file, i.count, shortDate(i.at))}
                  </span>
                </div>
                <Button
                  variant="secondary"
                  aria-label={`${strings.recycle.undoImport} ${i.file}`}
                  disabled={busyId === i.importId}
                  onClick={() => void undoImport(i)}
                >
                  {strings.recycle.undoImport}
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <p className={styles.intro}>{strings.recycle.body}</p>
      {error && <p role="alert">{error}</p>}
      {items && items.length === 0 && <p className={styles.empty}>{strings.recycle.empty}</p>}
      {items && items.length > 0 && (
        <ul className={styles.list}>
          {items.map(({ requirement: r, purgeAt }) => (
            <li key={r.id} className={styles.row}>
              <div className={styles.who}>
                <span className="text-body-strong">{r.name}</span>
                <span className="text-small">{r.number}</span>
              </div>
              <PartyTag party={r.party} />
              <div className={`${styles.when} text-small`}>
                <span>
                  {strings.recycle.deletedOn(
                    r.deletedAt ? shortDate(r.deletedAt) : '',
                    r.deletedBy ? (userName.get(r.deletedBy) ?? '') : '',
                  )}
                </span>
                <span>{strings.recycle.removedOn(shortDate(purgeAt))}</span>
              </div>
              <Button
                variant="secondary"
                aria-label={`${strings.recycle.restore} ${r.name}`}
                disabled={busyId === r.id}
                onClick={() => void restore({ requirement: r, purgeAt })}
              >
                {strings.recycle.restore}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  );
}
