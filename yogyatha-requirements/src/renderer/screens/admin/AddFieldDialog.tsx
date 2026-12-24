import { useState } from 'react';
import type { AdminForms, AdminListSummary } from '../../../shared/ipc';
import type { InputType, Party } from '../../../shared/types';
import { Button } from '../../components/Button';
import { Plus } from '../../components/icons';
import { Chip } from '../../components/Chip';
import { Dialog } from '../../components/Dialog';
import { Field } from '../../components/Field';
import { SelectField } from '../../components/SelectField';
import { Toggle } from '../../components/Toggle';
import { strings } from '../../strings';
import { addableTypes, parties } from './adminEdits';
import { cardIcon } from './fieldTypes';
import type { useAdminForms } from './useAdminForms';
import styles from './AddFieldDialog.module.css';

const t = strings.admin.add;
const types = strings.admin.types;
const newListValue = '__new';

interface AddFieldDialogProps {
  party: Party;
  forms: AdminForms;
  lists: AdminListSummary[];
  admin: ReturnType<typeof useAdminForms>;
  onClose: () => void;
}

/** Screen 12: choose the kind of answer, name the field and pick the forms that get it. */
export function AddFieldDialog({ party, forms, lists, admin, onClose }: AddFieldDialogProps) {
  const [input, setInput] = useState<InputType>('shortText');
  const [label, setLabel] = useState('');
  const [listKey, setListKey] = useState(newListValue);
  const [required, setRequired] = useState(false);
  const [chosen, setChosen] = useState<ReadonlySet<Party>>(new Set([party]));
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const takesList = input === 'dropdown' || input === 'autoMatch';
  const hasPhotos = (p: Party) =>
    (forms.forms[p].draft ?? forms.forms[p].published).fields.some((f) => f.input === 'photos');
  const blocked = (p: Party) => input === 'photos' && hasPhotos(p);
  const targets = parties.filter((p) => chosen.has(p) && !blocked(p));
  const ready = label.trim().length > 0 && targets.length > 0;

  async function submit() {
    if (!ready || saving) return;
    setSaving(true);
    setError('');
    admin.setNotice(null);
    const ok = await admin.addField({
      parties: targets,
      label: label.trim(),
      input: input as AddableInput,
      required,
      ...(takesList ? (listKey === newListValue ? { newList: true } : { listKey }) : {}),
    });
    setSaving(false);
    if (ok) onClose();
    else setError(admin.latestError() || strings.admin.saveFailed);
  }

  return (
    <Dialog
      open
      wide
      closeLabel={strings.common.close}
      title={t.title(strings.party[party])}
      onClose={onClose}
      actions={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t.cancel}
          </Button>
          <Button icon={Plus} onClick={() => void submit()} disabled={!ready || saving}>
            {t.submit}
          </Button>
        </>
      }
    >
      <p className={styles.intro}>{t.intro}</p>
      <div className={styles.grid} role="radiogroup" aria-label={t.typeGroup}>
        {addableTypes.map((type) => {
          const Icon = cardIcon(type);
          const info = types[type as keyof typeof types];
          const on = type === input;
          return (
            <button
              key={type}
              type="button"
              role="radio"
              aria-checked={on}
              className={`${styles.type} ${on ? styles.typeOn : ''}`}
              onClick={() => setInput(type)}
            >
              <Icon size={20} aria-hidden="true" />
              <span className="text-body-strong">{info.name}</span>
              <span className={`${styles.help} text-small`}>{info.help}</span>
            </button>
          );
        })}
      </div>

      <div className={styles.row}>
        <div className={styles.grow}>
          <label className="text-small-strong" htmlFor="add-label">
            {t.label}
          </label>
          <Field
            id="add-label"
            label={t.label}
            value={label}
            placeholder={t.labelPlaceholder}
            autoComplete="off"
            onChange={(e) => setLabel(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void submit();
              }
            }}
          />
        </div>
        {takesList && (
          <div className={styles.grow}>
            <label className="text-small-strong" htmlFor="add-list">
              {t.listLabel}
            </label>
            <SelectField
              id="add-list"
              label={t.listLabel}
              value={listKey}
              onChange={(e) => setListKey(e.target.value)}
              options={[
                { value: newListValue, label: t.newList(label.trim()) },
                ...lists.filter((l) => !l.builtIn).map((l) => ({ value: l.list.key, label: l.list.name })),
              ]}
            />
          </div>
        )}
        <div className={styles.requiredBox}>
          <span className="text-body-strong">{t.required}</span>
          <Toggle label={t.required} checked={required} onChange={setRequired} />
        </div>
      </div>

      <div className={styles.addTo}>
        <span className="text-small-strong">{t.addTo}</span>
        <div className={styles.chips} role="group" aria-label={t.addTo}>
          {parties.map((p) => (
            <Chip
              key={p}
              label={blocked(p) ? `${strings.party[p]} (${t.photosTaken})` : strings.party[p]}
              selected={chosen.has(p) && !blocked(p)}
              disabled={blocked(p)}
              onToggle={(on) =>
                setChosen((cur) => {
                  const next = new Set(cur);
                  if (on) next.add(p);
                  else next.delete(p);
                  return next;
                })
              }
            />
          ))}
        </div>
      </div>
      {error && (
        <p role="alert" className={`${styles.error} text-small`}>
          {error}
        </p>
      )}
    </Dialog>
  );
}

type AddableInput = Parameters<typeof window.api.forms.addField>[0]['input'];
