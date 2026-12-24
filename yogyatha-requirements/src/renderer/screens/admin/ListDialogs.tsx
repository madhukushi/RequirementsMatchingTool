import { useEffect, useState } from 'react';
import type { AdminOption, IpcResult, PendingOption } from '../../../shared/ipc';
import type { ListOptionRecord } from '../../../shared/types';
import { Button } from '../../components/Button';
import { Dialog } from '../../components/Dialog';
import { Field } from '../../components/Field';
import { SelectField } from '../../components/SelectField';
import { strings } from '../../strings';
import styles from './ListDialogs.module.css';

const t = strings.admin.dialogs;

interface NameDialogProps {
  title: string;
  label: string;
  initial: string;
  submit: string;
  /** Returns an error message, or '' when it worked (the dialog then closes). */
  onSubmit: (name: string) => Promise<string>;
  onClose: () => void;
}

/** One text box and a button: used for a new list, a renamed list and a renamed option. */
export function NameDialog({ title, label, initial, submit, onSubmit, onClose }: NameDialogProps) {
  const [name, setName] = useState(initial);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  async function go() {
    if (!name.trim() || saving) return;
    setSaving(true);
    const message = await onSubmit(name.trim());
    setSaving(false);
    if (message) setError(message);
    else onClose();
  }

  return (
    <Dialog
      open
      title={title}
      onClose={onClose}
      actions={
        <>
          <Button variant="secondary" onClick={onClose}>
            {strings.common.cancel}
          </Button>
          <Button onClick={() => void go()} disabled={!name.trim() || saving}>
            {submit}
          </Button>
        </>
      }
    >
      <label className="text-small-strong" htmlFor="name-dialog">
        {label}
      </label>
      <Field
        id="name-dialog"
        label={label}
        value={name}
        autoComplete="off"
        autoFocus
        error={error || undefined}
        onChange={(e) => {
          setName(e.target.value);
          setError('');
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            void go();
          }
        }}
      />
    </Dialog>
  );
}

interface DeleteOptionDialogProps {
  target: AdminOption;
  /** The other options on the same list that records could move to. */
  others: AdminOption[];
  onConfirm: (replacementId: string | undefined) => Promise<string>;
  onClose: () => void;
}

/** Deleting an option that records use asks for a replacement first (docs/01 section 5.8). */
export function DeleteOptionDialog({ target, others, onConfirm, onClose }: DeleteOptionDialogProps) {
  const [replacement, setReplacement] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const used = target.records > 0;

  async function go() {
    setSaving(true);
    const message = await onConfirm(used ? replacement : undefined);
    setSaving(false);
    if (message) setError(message);
    else onClose();
  }

  return (
    <Dialog
      open
      title={t.deleteTitle(target.option.label)}
      onClose={onClose}
      actions={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t.deleteKeep}
          </Button>
          <Button variant="danger" onClick={() => void go()} disabled={saving || (used && !replacement)}>
            {t.deleteConfirm}
          </Button>
        </>
      }
    >
      <p>{used ? t.deleteUsed(target.records, target.option.label) : t.deleteUnused}</p>
      {used && (
        <div className={styles.replace}>
          <label className="text-small-strong" htmlFor="replace-with">
            {t.replaceWith}
          </label>
          <SelectField
            id="replace-with"
            label={t.replaceWith}
            value={replacement}
            placeholder={t.replacePlaceholder}
            onChange={(e) => setReplacement(e.target.value)}
            options={others.map((o) => ({ value: o.option.id, label: o.option.label }))}
          />
        </div>
      )}
      {error && (
        <p role="alert" className={`${styles.error} text-small`}>
          {error}
        </p>
      )}
    </Dialog>
  );
}

interface ReviewDialogProps {
  listKey: string;
  listName: string;
  onChanged: () => void;
  onClose: () => void;
}

/** Options that staff typed: add each to the list, or merge a spelling mistake into an option that is there. */
export function ReviewDialog({ listKey, listName, onChanged, onClose }: ReviewDialogProps) {
  const [pending, setPending] = useState<PendingOption[] | null>(null);
  const [active, setActive] = useState<ListOptionRecord[]>([]);
  const [version, setVersion] = useState(0);
  const [mergeInto, setMergeInto] = useState<Record<string, string>>({});
  const [message, setMessage] = useState('');
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void Promise.all([window.api.lists.pending(listKey), window.api.lists.options(listKey)]).then(
      ([p, o]) => {
        if (cancelled) return;
        if (p.ok && o.ok) {
          setPending(p.data);
          setActive(o.data.filter((x) => x.status === 'active'));
        } else {
          setFailed(true);
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, [listKey, version]);

  async function act(run: () => Promise<IpcResult<unknown>>) {
    const res = await run();
    if (res.ok) {
      setMessage('');
      setVersion((v) => v + 1);
      onChanged();
    } else {
      setMessage(res.message || strings.admin.lists.saveFailed);
    }
  }

  return (
    <Dialog
      open
      wide
      title={t.reviewTitle(listName)}
      onClose={onClose}
      actions={<Button onClick={onClose}>{t.reviewDone}</Button>}
    >
      {failed && <p role="alert">{strings.admin.lists.loadFailed}</p>}
      {pending && pending.length === 0 && <p className={styles.muted}>{t.reviewEmpty}</p>}
      {pending && pending.length > 0 && (
        <ul className={styles.review}>
          {pending.map(({ option, records }) => (
            <li key={option.id} className={styles.reviewRow}>
              <div>
                <p className="text-body-strong">{option.label}</p>
                <p className={`${styles.muted} text-small`}>{t.reviewTyped(records)}</p>
              </div>
              <Button
                variant="secondary"
                aria-label={t.reviewAddFor(option.label)}
                onClick={() => void act(() => window.api.lists.approvePending(option.id))}
              >
                {t.reviewAdd}
              </Button>
              <div className={styles.merge}>
                <SelectField
                  label={t.reviewMergeFor(option.label)}
                  value={mergeInto[option.id] ?? ''}
                  placeholder={t.reviewMergePlaceholder}
                  onChange={(e) => setMergeInto((m) => ({ ...m, [option.id]: e.target.value }))}
                  options={active.map((o) => ({ value: o.id, label: o.label }))}
                />
                <Button
                  variant="secondary"
                  disabled={!mergeInto[option.id]}
                  aria-label={`${t.reviewMerge} ${option.label}`}
                  onClick={() =>
                    void act(() =>
                      window.api.lists.mergePending({
                        id: option.id,
                        intoId: mergeInto[option.id] as string,
                      }),
                    )
                  }
                >
                  {t.reviewMerge}
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {message && (
        <p role="status" className={`${styles.muted} text-small`}>
          {message}
        </p>
      )}
    </Dialog>
  );
}
