import { useEffect, useMemo, useState } from 'react';
import type { AdminListSummary, AdminOption } from '../../../shared/ipc';
import { Button } from '../../components/Button';
import { Field } from '../../components/Field';
import { ReorderTable } from '../../components/ReorderTable';
import type { Column } from '../../components/Table';
import { Toggle } from '../../components/Toggle';
import { Pencil, Plus, Trash2, TriangleAlert } from '../../components/icons';
import { strings } from '../../strings';
import { DeleteOptionDialog, NameDialog, ReviewDialog } from './ListDialogs';
import type { useAdminForms } from './useAdminForms';
import styles from './DropdownListsTab.module.css';

const t = strings.admin.lists;
const d = strings.admin.dialogs;
const parties = ['buyer', 'seller', 'builder'] as const;

const nounOf = (key: string): [string, string] => t.nouns[key] ?? t.defaultNoun;

/** "6 options, used in 3 forms", "48 places, learns new ones", "3 options, new" (screen 13). */
function summaryLine(s: AdminListSummary): string {
  const [one, many] = nounOf(s.list.key);
  const count = t.options(s.options, [one, many]);
  const used = parties.filter((p) => s.uses.some((u) => u.party === p));
  let tail: string;
  if (s.builtIn === 'callNotes') tail = t.callNotes;
  else if (s.builtIn === 'stage') tail = t.stageHeader;
  else if (s.list.allowNew && s.list.mode === 'autoMatch') tail = t.learns;
  else if (used.length === 1) tail = t.usedInForm(strings.party[used[0] as (typeof parties)[number]]);
  else if (used.length > 1) tail = t.usedInForms(used.length);
  else tail = t.isNew;
  return `${count}, ${tail}`;
}

/** "Property type on the Buyer, Seller and Builder forms". */
function usedBy(s: AdminListSummary): string {
  if (s.builtIn === 'stage') return t.usedBy(t.stageUse);
  if (s.builtIn === 'callNotes') return t.usedBy(t.callNotes);
  if (s.uses.length === 0) return t.notUsed;
  const byLabel = new Map<string, string[]>();
  for (const u of s.uses)
    byLabel.set(u.fieldLabel, [...(byLabel.get(u.fieldLabel) ?? []), strings.party[u.party]]);
  const order: string[] = parties.map((p) => strings.party[p]);
  const rank = (name: string) => order.indexOf(name);
  const parts = [...byLabel].map(([label, names]) =>
    t.onForm(label, t.forms([...names].sort((x, y) => rank(x) - rank(y)))),
  );
  return t.usedBy(parts.join('; '));
}

interface DropdownListsTabProps {
  admin: ReturnType<typeof useAdminForms>;
}

/** Screen 13: the lists, their options in order, how many records use each, and the options staff typed. */
export function DropdownListsTab({ admin }: DropdownListsTabProps) {
  const { lists, refreshLists } = admin;
  const [picked, setPicked] = useState('');
  const key = picked && lists.some((l) => l.list.key === picked) ? picked : (lists[0]?.list.key ?? '');
  const summary = lists.find((l) => l.list.key === key);

  const [loaded, setLoaded] = useState<{ key: string; options: AdminOption[] } | null>(null);
  const [version, setVersion] = useState(0);
  const [failed, setFailed] = useState('');
  const [newOption, setNewOption] = useState('');
  const [addError, setAddError] = useState('');
  const [dialog, setDialog] = useState<
    | { kind: 'newList' }
    | { kind: 'renameList' }
    | { kind: 'renameOption'; option: AdminOption }
    | { kind: 'deleteOption'; option: AdminOption }
    | { kind: 'review'; listKey: string }
    | null
  >(null);

  useEffect(() => {
    if (!key) return;
    let cancelled = false;
    void window.api.lists.adminOptions(key).then((res) => {
      if (cancelled) return;
      if (res.ok) {
        setLoaded({ key, options: res.data });
        setFailed('');
      } else setFailed(t.loadFailed);
    });
    return () => {
      cancelled = true;
    };
  }, [key, version]);

  const options = loaded && loaded.key === key ? loaded.options : null;
  const reload = () => {
    setVersion((v) => v + 1);
    void refreshLists();
  };

  async function onMove(from: string, to: string) {
    if (!options) return;
    const ids = options.map((o) => o.option.id);
    const a = ids.indexOf(from);
    const b = ids.indexOf(to);
    if (a < 0 || b < 0) return;
    ids.splice(b, 0, ...ids.splice(a, 1));
    // Show the new order straight away; the main process confirms it.
    setLoaded({ key, options: ids.map((id) => options.find((o) => o.option.id === id) as AdminOption) });
    const res = await window.api.lists.reorder({ listKey: key, ids });
    if (res.ok) setLoaded({ key, options: res.data });
    else {
      setFailed(res.message || t.saveFailed);
      reload();
    }
  }

  async function addOption() {
    const label = newOption.trim();
    if (!label || !key) return;
    const res = await window.api.lists.addOption({ listKey: key, label });
    if (res.ok) {
      setNewOption('');
      setAddError('');
      reload();
    } else setAddError(res.message || t.saveFailed);
  }

  async function setAllowNew(allowNew: boolean) {
    const res = await window.api.lists.setAllowNew({ listKey: key, allowNew });
    if (res.ok) void refreshLists();
    else setFailed(res.message || t.saveFailed);
  }

  const columns = useMemo<readonly Column<AdminOption>[]>(
    () => [
      {
        key: 'option',
        header: t.columnOption,
        render: (o) => <span className="text-body-strong">{o.option.label}</span>,
      },
      {
        key: 'records',
        header: t.columnRecords,
        className: styles.colRecords,
        render: (o) => <span className={styles.muted}>{t.records(o.records)}</span>,
      },
      {
        key: 'actions',
        header: t.columnActions,
        hideHeader: true,
        className: styles.colActions,
        render: (o) => (
          <span className={styles.actions}>
            <button
              type="button"
              className={styles.iconButton}
              aria-label={t.editOption(o.option.label)}
              disabled={o.locked}
              onClick={() => setDialog({ kind: 'renameOption', option: o })}
            >
              <Pencil size={16} aria-hidden="true" />
            </button>
            <button
              type="button"
              className={`${styles.iconButton} ${styles.danger}`}
              aria-label={t.deleteOption(o.option.label)}
              disabled={o.locked}
              onClick={() => setDialog({ kind: 'deleteOption', option: o })}
            >
              <Trash2 size={16} aria-hidden="true" />
            </button>
          </span>
        ),
      },
    ],
    [setDialog],
  );

  const toReview = lists.filter((l) => l.pending > 0);
  const canLearn = summary?.list.mode === 'autoMatch';

  return (
    <div className={styles.layout}>
      <div className={styles.side}>
        <section className={styles.listsCard} aria-label={t.heading}>
          <div className={styles.listsHead}>
            <h2 className="text-heading">{t.heading}</h2>
            <Button variant="quiet" icon={Plus} onClick={() => setDialog({ kind: 'newList' })}>
              {t.newList}
            </Button>
          </div>
          <ul className={styles.listItems}>
            {lists.map((l) => (
              <li key={l.list.key}>
                <button
                  type="button"
                  aria-pressed={l.list.key === key}
                  className={`${styles.listItem} ${l.list.key === key ? styles.listOn : ''}`}
                  onClick={() => setPicked(l.list.key)}
                >
                  <span className="text-body-strong">{l.list.name}</span>
                  <span className={`${styles.muted} text-small`}>{summaryLine(l)}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>

        {toReview.map((l) => {
          const [one, many] = nounOf(l.list.key);
          const noun = l.pending === 1 ? one : many;
          return (
            <section key={l.list.key} className={styles.review} aria-label={t.reviewTitle(l.pending, noun)}>
              <p className={`${styles.reviewTitle} text-body-strong`}>
                <TriangleAlert size={16} aria-hidden="true" />
                {t.reviewTitle(l.pending, noun)}
              </p>
              <p className="text-small">{t.reviewBody(many, l.list.name)}</p>
              <Button
                variant="secondary"
                aria-label={`${t.review}: ${l.list.name}`}
                onClick={() => setDialog({ kind: 'review', listKey: l.list.key })}
              >
                {t.review}
              </Button>
            </section>
          );
        })}
      </div>

      {summary && (
        <section className={styles.editor} aria-label={summary.list.name}>
          <div className={styles.editorHead}>
            <div>
              <h2 className="text-heading">{summary.list.name}</h2>
              <p className={`${styles.muted} text-small`}>{usedBy(summary)}</p>
            </div>
            <Button variant="secondary" icon={Pencil} onClick={() => setDialog({ kind: 'renameList' })}>
              {t.rename}
            </Button>
          </div>

          <div className={styles.allowNew}>
            <div>
              <p className="text-body-strong">{t.allowNew}</p>
              <p className={`${styles.muted} text-small`}>
                {!canLearn ? t.allowNewFixed : summary.list.allowNew ? t.allowNewOn : t.allowNewOff}
              </p>
            </div>
            <Toggle
              label={t.allowNew}
              checked={summary.list.allowNew}
              disabled={!canLearn}
              onChange={(on) => void setAllowNew(on)}
            />
          </div>

          {failed && (
            <p role="alert" className={`${styles.error} text-small`}>
              {failed}
            </p>
          )}

          {options && (
            <ReorderTable
              columns={columns}
              rows={options}
              rowKey={(o) => o.option.id}
              caption={t.table(summary.list.name)}
              orderHeader={t.columnOrder}
              isLocked={(o) => o.locked}
              moveLabel={(o) => t.moveOption(o.option.label)}
              lockedLabel={(o) => t.lockedStage(o.option.label)}
              onMove={(from, to) => void onMove(from, to)}
              empty={t.empty}
              bare
            />
          )}

          <div className={styles.add}>
            <div className={styles.addField}>
              <Field
                label={t.addPlaceholder}
                placeholder={t.addPlaceholder}
                value={newOption}
                autoComplete="off"
                error={addError || undefined}
                onChange={(e) => {
                  setNewOption(e.target.value);
                  setAddError('');
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void addOption();
                  }
                }}
              />
            </div>
            <Button icon={Plus} onClick={() => void addOption()} disabled={!newOption.trim()}>
              {t.add}
            </Button>
          </div>
        </section>
      )}

      {dialog?.kind === 'newList' && (
        <NameDialog
          title={d.newListTitle}
          label={d.newListName}
          initial=""
          submit={d.newListSubmit}
          onClose={() => setDialog(null)}
          onSubmit={async (name) => {
            const res = await window.api.lists.createList({ name });
            if (!res.ok) return res.message || t.saveFailed;
            await refreshLists();
            setPicked(res.data.key);
            return '';
          }}
        />
      )}
      {dialog?.kind === 'renameList' && summary && (
        <NameDialog
          title={d.renameListTitle}
          label={d.renameListName}
          initial={summary.list.name}
          submit={d.save}
          onClose={() => setDialog(null)}
          onSubmit={async (name) => {
            const res = await window.api.lists.renameList({ listKey: key, name });
            if (!res.ok) return res.message || t.saveFailed;
            await refreshLists();
            return '';
          }}
        />
      )}
      {dialog?.kind === 'renameOption' && (
        <NameDialog
          title={d.renameOptionTitle}
          label={d.renameOptionName}
          initial={dialog.option.option.label}
          submit={d.save}
          onClose={() => setDialog(null)}
          onSubmit={async (label) => {
            const res = await window.api.lists.renameOption({ id: dialog.option.option.id, label });
            if (!res.ok) return res.message || t.saveFailed;
            reload();
            return '';
          }}
        />
      )}
      {dialog?.kind === 'deleteOption' && options && (
        <DeleteOptionDialog
          target={dialog.option}
          others={options.filter((o) => o.option.id !== dialog.option.option.id)}
          onClose={() => setDialog(null)}
          onConfirm={async (replacementId) => {
            const res = await window.api.lists.deleteOption({
              id: dialog.option.option.id,
              ...(replacementId ? { replacementId } : {}),
            });
            if (!res.ok) return res.message || t.saveFailed;
            reload();
            return '';
          }}
        />
      )}
      {dialog?.kind === 'review' && (
        <ReviewDialog
          listKey={dialog.listKey}
          listName={lists.find((l) => l.list.key === dialog.listKey)?.list.name ?? ''}
          onChanged={reload}
          onClose={() => setDialog(null)}
        />
      )}
    </div>
  );
}
