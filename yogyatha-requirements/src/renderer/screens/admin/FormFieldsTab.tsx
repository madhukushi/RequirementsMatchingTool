import { useMemo, useState } from 'react';
import type { FieldDefinition, Party } from '../../../shared/types';
import { Button } from '../../components/Button';
import { PartyTag } from '../../components/PartyTag';
import { ReorderTable } from '../../components/ReorderTable';
import type { Column } from '../../components/Table';
import { Toggle } from '../../components/Toggle';
import { Pencil, Plus } from '../../components/icons';
import { strings } from '../../strings';
import { copyField, moveField, parties, patchField, removeField, working } from './adminEdits';
import { AddFieldDialog } from './AddFieldDialog';
import { FieldPanel } from './FieldPanel';
import { typeIcon, typeLine } from './fieldTypes';
import type { useAdminForms } from './useAdminForms';
import styles from './FormFieldsTab.module.css';

const t = strings.admin.fields;

const publishedDay = (iso: string) =>
  iso ? new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : '';

interface FormFieldsTabProps {
  admin: ReturnType<typeof useAdminForms>;
  party: Party;
  onParty: (party: Party) => void;
}

/** Screen 11: pick a form, see its fields, reorder them, switch Required and Shown, and edit one in the side panel. */
export function FormFieldsTab({ admin, party, onParty }: FormFieldsTabProps) {
  const { forms, lists, save } = admin;
  // `undefined` = the first editable field is open; '' = the panel was closed.
  const [picked, setPicked] = useState<Partial<Record<Party, string>>>({});
  const [adding, setAdding] = useState(false);

  const def = useMemo(() => (forms ? working(forms, party) : null), [forms, party]);
  const listName = (key: string) => lists.find((l) => l.list.key === key)?.list.name ?? key;

  const selectedKey = def
    ? (picked[party] ?? def.fields.find((f) => !f.locked)?.key ?? def.fields[0]?.key ?? '')
    : '';
  const selected = def?.fields.find((f) => f.key === selectedKey);

  const columns = useMemo<readonly Column<FieldDefinition>[]>(
    () => [
      {
        key: 'field',
        header: t.columnField,
        render: (f) => (
          <span className={styles.fieldName}>
            <span className="text-body-strong">{f.label}</span>
            {!f.shown && <span className={`${styles.hiddenTag} text-small-strong`}>{t.hidden}</span>}
          </span>
        ),
      },
      {
        key: 'type',
        header: t.columnType,
        className: styles.colType,
        render: (f) => {
          const Icon = typeIcon[f.input];
          return (
            <span className={styles.typeCell}>
              <Icon size={16} aria-hidden="true" />
              {typeLine(f, listName)}
            </span>
          );
        },
      },
      {
        key: 'required',
        header: t.columnRequired,
        className: styles.colToggle,
        render: (f) => (
          <Toggle
            label={t.requiredFor(f.label)}
            checked={f.required}
            disabled={f.locked}
            onChange={(required) => void save((cur) => patchField(cur, party, f.key, { required }))}
          />
        ),
      },
      {
        key: 'shown',
        header: t.columnShown,
        className: styles.colToggle,
        render: (f) => (
          <Toggle
            label={t.shownFor(f.label)}
            checked={f.shown}
            disabled={f.locked}
            onChange={(shown) => void save((cur) => patchField(cur, party, f.key, { shown }))}
          />
        ),
      },
      {
        key: 'edit',
        header: t.columnEdit,
        hideHeader: true,
        className: styles.colEdit,
        render: (f) => (
          <button
            type="button"
            className={styles.iconButton}
            aria-label={t.editField(f.label)}
            onClick={(e) => {
              e.stopPropagation();
              setPicked((p) => ({ ...p, [party]: f.key }));
            }}
          >
            <Pencil size={16} aria-hidden="true" />
          </button>
        ),
      },
    ],
    // `listName` reads `lists`, so the table redraws when the lists load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [party, save, lists],
  );

  if (!forms || !def) return null;

  return (
    <div className={styles.layout}>
      <div className={styles.main}>
        <div className={styles.cards} role="group" aria-label={t.pickForm}>
          {parties.map((p) => {
            const view = forms.forms[p];
            return (
              <button
                key={p}
                type="button"
                aria-pressed={p === party}
                className={`${styles.card} ${p === party ? styles.cardOn : ''}`}
                onClick={() => onParty(p)}
              >
                <PartyTag party={p} />
                <span className={styles.cardText}>
                  <span className="text-body-strong">{t.formCard(strings.party[p])}</span>
                  <span className={`${styles.help} text-small`}>
                    {t.cardLine(view.published.fields.length, publishedDay(forms.publishedAt[p]))}
                  </span>
                </span>
              </button>
            );
          })}
        </div>

        <ReorderTable
          columns={columns}
          rows={def.fields}
          rowKey={(f) => f.key}
          selectedKey={selectedKey}
          onRowClick={(f) => setPicked((p) => ({ ...p, [party]: f.key }))}
          caption={t.table(strings.party[party])}
          orderHeader={t.columnOrder}
          isLocked={(f) => f.locked === true}
          moveLabel={(f) => t.moveHandle(f.label)}
          lockedLabel={(f) => t.lockedHandle(f.label)}
          onMove={(from, to) => void save((cur) => [moveField(working(cur, party), from, to)])}
          empty={t.empty}
          footer={
            <>
              <Button variant="quiet" icon={Plus} onClick={() => setAdding(true)}>
                {t.add}
              </Button>
              <p className={`${styles.help} text-small`}>{t.hint}</p>
            </>
          }
        />
      </div>

      {selected && (
        <FieldPanel
          party={party}
          def={def}
          field={selected}
          forms={forms}
          lists={lists}
          onPatch={(patch) => void save((cur) => patchField(cur, party, selected.key, patch))}
          onToggleForm={(other, on) =>
            void save((cur) => {
              const target = working(cur, other);
              return [on ? copyField(target, selected) : removeField(target, selected.key)];
            })
          }
          onRemove={() => {
            void save((cur) => [removeField(working(cur, party), selected.key)]);
            setPicked((p) => ({ ...p, [party]: '' }));
          }}
          onClose={() => setPicked((p) => ({ ...p, [party]: '' }))}
        />
      )}

      {adding && (
        <AddFieldDialog
          party={party}
          forms={forms}
          lists={lists}
          admin={admin}
          onClose={() => {
            admin.setNotice(null);
            setAdding(false);
          }}
        />
      )}
    </div>
  );
}
