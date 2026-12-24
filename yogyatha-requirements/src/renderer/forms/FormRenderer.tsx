import { useMemo, useState, type ReactNode } from 'react';
import type { ListOptionRecord } from '../../shared/types';
import type { FieldDefinition, FormDefinition, Party } from '../../shared/types';
import { mapUrl } from '../../shared/validation';
import { Button } from '../components/Button';
import { Chip } from '../components/Chip';
import { Field } from '../components/Field';
import { FileTag } from '../components/FileTag';
import { SegmentedSwitch } from '../components/SegmentedSwitch';
import { SelectField } from '../components/SelectField';
import { TextArea } from '../components/TextArea';
import { Toggle } from '../components/Toggle';
import { ExternalLink, Eye, ImagePlus, IndianRupee, Paperclip, Phone } from '../components/icons';
import type { FileType } from '../components/FileTag';
import { strings } from '../strings';
import { AutoMatchInput } from './AutoMatchInput';
import { toRows, type FieldValue, type FormErrors, type FormState } from './formModel';
import styles from './FormRenderer.module.css';

interface FormRendererProps {
  form: FormDefinition;
  party: Party;
  onPartyChange: (party: Party) => void;
  state: FormState;
  errors: FormErrors;
  /** Options for dropdowns and chips, by list key. */
  options: Record<string, ListOptionRecord[]>;
  onChange: (key: string, value: FieldValue) => void;
  onBlur: (key: string) => void;
  /** The field that takes focus when the form opens. */
  autoFocusKey?: string;
  /** The working Photos row. Without it the row is the empty one from the design, as in the admin preview. */
  photos?: ReactNode;
}

/** Draws any form definition. Every input type from docs/03 has a control here. */
export function FormRenderer({
  form,
  party,
  onPartyChange,
  state,
  errors,
  options,
  onChange,
  onBlur,
  autoFocusKey,
  photos,
}: FormRendererProps) {
  const rows = useMemo(() => toRows(form.fields.filter((f) => f.shown)), [form]);

  return (
    <div className={styles.form}>
      {rows.map((row) => {
        const first = row.fields[0] as FieldDefinition;
        // A row of fields (for example type, size and budget) is labelled by the group.
        const labelFor = row.fields.length === 1 ? `field-${first.key}` : undefined;
        let dropdowns = 0;
        return (
          <div key={row.key} className={styles.row}>
            <label className={`${styles.label} text-body-strong`} htmlFor={labelFor}>
              {row.label}
            </label>
            <div className={row.fields.length > 1 ? styles.group : styles.single}>
              {row.fields.map((f) => {
                const width = f.input === 'dropdown' && row.fields.length > 1 ? dropdowns++ : -1;
                return (
                  <div
                    key={f.key}
                    className={[styles.cell, width === 0 ? styles.w1 : '', width === 1 ? styles.w2 : '']
                      .filter(Boolean)
                      .join(' ')}
                  >
                    <Control
                      field={f}
                      single={row.fields.length === 1}
                      party={party}
                      onPartyChange={onPartyChange}
                      value={state[f.key]}
                      error={errors[f.key]}
                      options={f.listKey ? (options[f.listKey] ?? []) : []}
                      onChange={(v) => onChange(f.key, v)}
                      onBlur={() => onBlur(f.key)}
                      autoFocus={autoFocusKey === f.key}
                      photos={photos}
                    />
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}

interface ControlProps {
  field: FieldDefinition;
  /** Alone in its row, so its own label names it. */
  single: boolean;
  party: Party;
  onPartyChange: (party: Party) => void;
  value: FieldValue;
  error?: string;
  options: ListOptionRecord[];
  onChange: (value: FieldValue) => void;
  onBlur: () => void;
  autoFocus: boolean;
  photos?: ReactNode;
}

function Control({
  field: f,
  single,
  party,
  onPartyChange,
  value,
  error,
  options,
  onChange,
  onBlur,
  autoFocus,
  photos,
}: ControlProps) {
  const text = typeof value === 'string' ? value : '';
  const id = `field-${f.key}`;
  const placeholder = f.hint ?? undefined;

  switch (f.input) {
    case 'partySwitch':
      return <SegmentedSwitch value={party} onChange={onPartyChange} label={f.label} />;

    case 'longText':
      return (
        <TextArea
          id={id}
          label={f.label}
          value={text}
          placeholder={placeholder}
          error={error}
          autoFocus={autoFocus}
          onChange={(e) => onChange(e.target.value)}
          onBlur={onBlur}
        />
      );

    case 'dropdown': {
      const active = options.filter((o) => o.status === 'active' && !o.deletedAt);
      // A saved value that was later archived still shows, so opening an old record does not blank the field.
      const shown =
        text && !active.some((o) => o.value === text)
          ? [...active, ...options.filter((o) => o.value === text)]
          : active;
      return (
        <SelectField
          id={id}
          label={f.label}
          value={text}
          placeholder={f.hint ?? f.label}
          options={shown.map((o) => ({ value: o.value, label: o.label }))}
          onChange={(e) => onChange(e.target.value)}
          onBlur={onBlur}
        />
      );
    }

    case 'autoMatch':
      return (
        <AutoMatchInput
          listKey={f.listKey ?? ''}
          label={f.label}
          value={text}
          placeholder={placeholder}
          error={error}
          autoFocus={autoFocus}
          onChange={onChange}
          onBlur={onBlur}
        />
      );

    case 'mobile':
      return (
        <Field
          id={id}
          label={f.label}
          icon={Phone}
          inputMode="tel"
          autoComplete="off"
          value={text}
          placeholder={placeholder}
          error={error}
          onChange={(e) => onChange(e.target.value)}
          onBlur={onBlur}
        />
      );

    case 'mapLink':
      return <MapLink id={id} field={f} text={text} error={error} onChange={onChange} onBlur={onBlur} />;

    case 'number':
      return (
        <Field
          id={id}
          label={f.label}
          inputMode="decimal"
          autoComplete="off"
          value={text}
          suffix={f.hint}
          error={error}
          onChange={(e) => onChange(e.target.value)}
          onBlur={onBlur}
        />
      );

    case 'priceRange':
      return (
        <Field
          id={id}
          label={f.label}
          icon={single ? IndianRupee : undefined}
          autoComplete="off"
          value={text}
          prefix={f.prefix}
          placeholder={f.prefix ? undefined : placeholder}
          error={error}
          onChange={(e) => onChange(e.target.value)}
          onBlur={onBlur}
        />
      );

    case 'date':
      return (
        <Field
          id={id}
          label={f.label}
          type="date"
          value={text}
          error={error}
          onChange={(e) => onChange(e.target.value)}
          onBlur={onBlur}
        />
      );

    case 'yesNo':
      return <Toggle label={f.label} checked={value === true} onChange={onChange} />;

    case 'chips': {
      const selected = Array.isArray(value) ? value : [];
      return (
        <div>
          <div className={styles.chips} role="group" aria-label={f.label}>
            {options
              .filter((o) => o.status === 'active' && !o.deletedAt)
              .map((o) => (
                <Chip
                  key={o.value}
                  label={o.label}
                  selected={selected.includes(o.value)}
                  onToggle={(on) =>
                    onChange(on ? [...selected, o.value] : selected.filter((v) => v !== o.value))
                  }
                />
              ))}
          </div>
          {error && (
            <p className={`${styles.error} text-small`} role="alert">
              {error}
            </p>
          )}
        </div>
      );
    }

    case 'file':
      return <FileRow value={value} />;

    case 'photos':
      return photos ?? <PhotosArea />;

    default:
      return (
        <Field
          id={id}
          label={f.label}
          autoComplete="off"
          value={text}
          placeholder={placeholder}
          error={error}
          autoFocus={autoFocus}
          onChange={(e) => onChange(e.target.value)}
          onBlur={onBlur}
        />
      );
  }
}

function MapLink({
  id,
  field,
  text,
  error,
  onChange,
  onBlur,
}: {
  id: string;
  field: FieldDefinition;
  text: string;
  error?: string;
  onChange: (value: FieldValue) => void;
  onBlur: () => void;
}) {
  const [failed, setFailed] = useState(false);
  const canOpen = !!text.trim() && mapUrl(text) !== null;
  return (
    <div className={styles.mapRow}>
      <Field
        id={id}
        label={field.label}
        autoComplete="off"
        value={text}
        placeholder={field.hint}
        error={error ?? (failed ? strings.form.openMapFailed : undefined)}
        onChange={(e) => {
          setFailed(false);
          onChange(e.target.value);
        }}
        onBlur={onBlur}
      />
      <Button
        variant="secondary"
        icon={ExternalLink}
        disabled={!canOpen}
        onClick={() => {
          void window.api.app.openMap(text).then((res) => setFailed(!res.ok));
        }}
      >
        {strings.form.openMap}
      </Button>
    </div>
  );
}

/** The Brochure row. Picking and viewing files needs the shared Drive folder, which is built in phase 6. */
function FileRow({ value }: { value: FieldValue }) {
  const file = typeof value === 'object' && value !== null && !Array.isArray(value) ? value : undefined;
  return (
    <div className={styles.fileRow}>
      {file ? (
        <>
          <FileTag type={file.type as FileType} />
          <span className={`${styles.fileName} text-body`}>{file.name}</span>
          <Button variant="quiet" icon={Eye} disabled title={strings.form.fileLater}>
            {strings.form.fileView}
          </Button>
          <Button variant="secondary" icon={Paperclip} disabled title={strings.form.fileLater}>
            {strings.form.fileReplace}
          </Button>
        </>
      ) : (
        <>
          <span className={`${styles.fileName} ${styles.muted} text-body`}>{strings.form.noFile}</span>
          <Button variant="secondary" icon={Paperclip} disabled title={strings.form.fileLater}>
            {strings.form.fileAdd}
          </Button>
        </>
      )}
    </div>
  );
}

/** The empty Photos box from screen 7, for places where nothing can be added (the admin preview). */
function PhotosArea() {
  return (
    <div className={styles.photos}>
      <div className={styles.drop}>
        <ImagePlus size={22} aria-hidden="true" />
        <span className="text-body">{strings.form.photosDrop}</span>
      </div>
      <div className={styles.photoButtons}>
        <Button variant="secondary" icon={ImagePlus} disabled>
          {strings.form.addPhotos}
        </Button>
        <Button variant="secondary" icon={Eye} disabled>
          {strings.form.viewPhotos}
        </Button>
      </div>
    </div>
  );
}
