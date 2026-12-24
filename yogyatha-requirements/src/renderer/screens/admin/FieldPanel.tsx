import type { AdminForms, AdminListSummary } from '../../../shared/ipc';
import type { FieldDefinition, FormDefinition, Party } from '../../../shared/types';
import { Button } from '../../components/Button';
import { Chip } from '../../components/Chip';
import { SelectField } from '../../components/SelectField';
import { Toggle } from '../../components/Toggle';
import { Trash2, X } from '../../components/icons';
import { strings } from '../../strings';
import { parties } from './adminEdits';
import { CommitField } from './CommitField';
import { typeLine } from './fieldTypes';
import styles from './FormFieldsTab.module.css';

const t = strings.admin.panel;

interface FieldPanelProps {
  party: Party;
  def: FormDefinition;
  field: FieldDefinition;
  forms: AdminForms;
  lists: AdminListSummary[];
  onPatch: (patch: Partial<FieldDefinition>) => void;
  onToggleForm: (party: Party, on: boolean) => void;
  onRemove: () => void;
  onClose: () => void;
}

function Row({
  title,
  help,
  checked,
  onChange,
  disabled,
}: {
  title: string;
  help: string;
  checked: boolean;
  onChange: (on: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <div className={styles.setting}>
      <div>
        <p className="text-body-strong">{title}</p>
        <p className={`${styles.help} text-small`}>{help}</p>
      </div>
      <Toggle label={title} checked={checked} onChange={onChange} disabled={disabled} />
    </div>
  );
}

/** The side panel for the selected field (screen 11). */
export function FieldPanel({
  party,
  def,
  field,
  forms,
  lists,
  onPatch,
  onToggleForm,
  onRemove,
  onClose,
}: FieldPanelProps) {
  const index = def.fields.findIndex((f) => f.key === field.key);
  const listName = (key: string) => lists.find((l) => l.list.key === key)?.list.name ?? key;
  const has = (p: Party) =>
    (forms.forms[p].draft ?? forms.forms[p].published).fields.some((f) => f.key === field.key);
  const sharedCount = parties.filter(has).length;
  const own = field.storeIn === 'column';

  return (
    <aside className={styles.panel} aria-label={t.title(field.label)}>
      <div className={styles.panelHead}>
        <div>
          <h2 className="text-heading">{field.label}</h2>
          <p className={`${styles.help} text-small`}>
            {t.position(strings.party[party], index + 1, def.fields.length)}
          </p>
        </div>
        <button type="button" className={styles.close} aria-label={t.close} onClick={onClose}>
          <X size={18} aria-hidden="true" />
        </button>
      </div>

      {/* Keyed by the field, so a different field starts with its own text. */}
      <div className={styles.fieldGroup} key={`${party}:${field.key}`}>
        <label className="text-small-strong" htmlFor="panel-label">
          {t.label}
        </label>
        <CommitField
          id="panel-label"
          label={t.label}
          value={field.label}
          validate={(v) => (v ? undefined : t.labelRequired)}
          onCommit={(label) => onPatch({ label })}
        />
        <label className="text-small-strong" htmlFor="panel-input">
          {t.input}
        </label>
        <SelectField
          id="panel-input"
          label={t.input}
          value={field.input}
          disabled
          options={[{ value: field.input, label: typeLine(field, listName) }]}
          onChange={() => undefined}
        />
        <p className={`${styles.help} text-small`}>{t.inputLocked}</p>
        <label className="text-small-strong" htmlFor="panel-hint">
          {t.hint}
        </label>
        <CommitField
          id="panel-hint"
          label={t.hint}
          value={field.hint ?? ''}
          onCommit={(hint) => onPatch({ hint: hint || undefined })}
        />
      </div>

      <div className={styles.settings}>
        <Row
          title={t.required}
          help={t.requiredHelp}
          checked={field.required}
          disabled={field.locked}
          onChange={(required) => onPatch({ required })}
        />
        {field.input === 'mobile' && (
          <Row
            title={t.digits}
            help={t.digitsHelp}
            checked={Boolean(field.rules?.digits)}
            // The record's own numbers are always checked, so the switch stays on for them.
            disabled={own}
            onChange={(on) => {
              const { digits: _digits, ...rest } = field.rules ?? {};
              const rules = on ? { ...rest, digits: 10 } : rest;
              onPatch({ rules: Object.keys(rules).length > 0 ? rules : undefined });
            }}
          />
        )}
        <Row
          title={t.showInList}
          help={t.showInListHelp}
          checked={field.showInList === true}
          // Name, location and contact already have a column on the list.
          disabled={own}
          onChange={(showInList) => onPatch({ showInList })}
        />
        <Row
          title={t.aiSearch}
          help={t.aiSearchHelp}
          checked={field.aiSearchable === true}
          onChange={(aiSearchable) => onPatch({ aiSearchable })}
        />
      </div>

      <div className={styles.sameField}>
        <p className="text-small-strong">{t.sameField}</p>
        <div className={styles.chips} role="group" aria-label={t.sameField}>
          {parties.map((p) => (
            <Chip
              key={p}
              label={strings.party[p]}
              selected={has(p)}
              disabled={p === party || field.locked === true}
              onToggle={(on) => onToggleForm(p, on)}
            />
          ))}
        </div>
        {sharedCount > 1 && <p className={`${styles.help} text-small`}>{t.sameFieldNote}</p>}
      </div>

      <Button
        variant="secondary"
        icon={Trash2}
        className={styles.remove}
        disabled={field.locked}
        title={field.locked ? t.removeLocked : t.removeNote}
        onClick={onRemove}
      >
        {t.remove}
      </Button>
    </aside>
  );
}
