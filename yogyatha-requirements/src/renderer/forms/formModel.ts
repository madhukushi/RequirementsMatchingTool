import type { RequirementDraft, RequirementValuesInput } from '../../shared/schemas';
import { formatPrice, isPriceValue, parsePrice, priceHelp } from '../../shared/price';
import type { FieldDefinition, FormDefinition, Party, WaitingOn } from '../../shared/types';
import { formatMobile, isValidMapLink, mobileError, normaliseMobile } from '../../shared/validation';
import { strings } from '../strings';

/** A file shown in a File field (the Brochure). The real file lives in the shared Drive folder. */
export interface FileValue {
  name: string;
  type: string;
}

/** What the screen keeps for each field while the form is open. Text, numbers and prices are kept as typed. */
export type FieldValue = string | string[] | boolean | FileValue | undefined;
export type FormState = Record<string, FieldValue>;
export type FormErrors = Record<string, string>;

/** The fields a person fills in. The party switch and the photos have their own controls. */
export const editableFields = (form: FormDefinition): FieldDefinition[] =>
  form.fields.filter((f) => f.shown && f.input !== 'partySwitch' && f.input !== 'photos');

const columnOf = (f: FieldDefinition): string | undefined =>
  f.storeIn === 'column' ? (f.columnName ?? f.key) : undefined;

function rawFor(f: FieldDefinition, values: RequirementDraft): unknown {
  const column = columnOf(f);
  if (column) return (values as Record<string, unknown>)[column];
  if (f.storeIn === 'data') return values.data?.[f.key];
  return undefined;
}

const isFile = (v: unknown): v is FileValue =>
  typeof v === 'object' &&
  v !== null &&
  typeof (v as FileValue).name === 'string' &&
  typeof (v as FileValue).type === 'string';

/** Turns saved values (a record or a draft) into what the form shows. */
export function stateFromValues(form: FormDefinition, values: RequirementDraft): FormState {
  const state: FormState = {};
  for (const f of editableFields(form)) {
    const raw = rawFor(f, values);
    switch (f.input) {
      case 'mobile':
        state[f.key] = typeof raw === 'string' ? formatMobile(raw) : '';
        break;
      case 'number':
        state[f.key] =
          typeof raw === 'number' ? raw.toLocaleString('en-IN') : typeof raw === 'string' ? raw : '';
        break;
      case 'priceRange':
        state[f.key] = isPriceValue(raw) ? formatPrice(raw) : typeof raw === 'string' ? raw : '';
        break;
      case 'chips':
        state[f.key] = Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string') : [];
        break;
      case 'yesNo':
        state[f.key] = raw === true;
        break;
      case 'file':
        state[f.key] = isFile(raw) ? raw : undefined;
        break;
      default:
        state[f.key] = typeof raw === 'string' ? raw : '';
    }
  }
  return state;
}

export interface HeaderValues {
  stage: string;
  handledBy: string;
  waitingOn: WaitingOn;
  /** The next call day as YYYY-MM-DD, or empty. */
  followUpOn: string;
}

/**
 * Turns the form back into the values the main process takes. Fields that were not touched keep their saved value,
 * so a price such as ₹12.35 lakh is never rounded by being shown and saved again. Fields that are hidden keep their data.
 * Text that cannot be read yet (a half-typed price) is kept as typed, so a draft can hold it.
 */
export function toValues(
  form: FormDefinition,
  party: Party,
  state: FormState,
  initial: FormState,
  base: RequirementDraft,
  header: HeaderValues,
): RequirementValuesInput {
  const columns: Record<string, unknown> = {};
  const data: Record<string, unknown> = { ...(base.data ?? {}) };

  for (const f of editableFields(form)) {
    const value = state[f.key];
    const untouched = value === initial[f.key] || sameList(value, initial[f.key]);
    const out = untouched ? rawFor(f, base) : convert(f, value);
    const column = columnOf(f);
    if (column) {
      if (out === undefined || out === '') delete columns[column];
      else columns[column] = out;
    } else if (f.storeIn === 'data') {
      if (out === undefined || out === '') delete data[f.key];
      else data[f.key] = out;
    }
  }

  return {
    party,
    name: str(columns['name']),
    locationText: str(columns['locationText']),
    ...(columns['gpsUrl'] ? { gpsUrl: str(columns['gpsUrl']) } : {}),
    ...(columns['builderText'] ? { builderText: str(columns['builderText']) } : {}),
    contact: str(columns['contact']),
    ...(columns['altContact'] ? { altContact: str(columns['altContact']) } : {}),
    stage: header.stage,
    handledBy: header.handledBy,
    waitingOn: header.waitingOn,
    followUpOn: header.followUpOn,
    data,
    ...(base.formVersion ? { formVersion: base.formVersion } : {}),
  };
}

const str = (v: unknown): string => (typeof v === 'string' ? v : '');

function sameList(a: FieldValue, b: FieldValue): boolean {
  return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => x === b[i]);
}

function convert(f: FieldDefinition, value: FieldValue): unknown {
  switch (f.input) {
    case 'number': {
      const text = typeof value === 'string' ? value.replace(/,/g, '').trim() : '';
      if (!text) return undefined;
      const n = Number(text);
      return Number.isFinite(n) ? n : text;
    }
    case 'priceRange': {
      const text = typeof value === 'string' ? value.trim() : '';
      if (!text) return undefined;
      return parsePrice(text) ?? text;
    }
    case 'mobile':
      return typeof value === 'string' ? normaliseMobile(value) : undefined;
    case 'chips':
      return Array.isArray(value) && value.length > 0 ? value : undefined;
    case 'yesNo':
      return value === true ? true : undefined;
    case 'file':
      return isFile(value) ? value : undefined;
    default:
      return typeof value === 'string' ? value.trim() : undefined;
  }
}

/** Checks every shown field. Returns one message per field with a problem. */
export function validateForm(form: FormDefinition, state: FormState): FormErrors {
  const errors: FormErrors = {};
  for (const f of editableFields(form)) {
    const message = checkField(f, state[f.key]);
    if (message) errors[f.key] = message;
  }
  return errors;
}

export function checkField(f: FieldDefinition, value: FieldValue): string | null {
  const empty =
    value === undefined ||
    value === '' ||
    (typeof value === 'string' && value.trim() === '') ||
    (Array.isArray(value) && value.length === 0);

  if (empty) return f.required && f.input !== 'yesNo' ? strings.form.required(f.label) : null;
  if (typeof value !== 'string') return null;

  switch (f.input) {
    case 'mobile':
      // An admin can turn the digit check off for a mobile field that is not one of the record's own numbers.
      return f.rules?.digits ? mobileError(value, f.rules.digits) : null;
    case 'mapLink':
      return isValidMapLink(value) ? null : strings.form.mapLinkInvalid;
    case 'priceRange':
      return parsePrice(value) ? null : priceHelp;
    case 'number': {
      const n = Number(value.replace(/,/g, ''));
      if (!Number.isFinite(n)) return strings.form.numberInvalid;
      if (f.rules?.min !== undefined && n < f.rules.min) return strings.form.numberMin(f.rules.min);
      if (f.rules?.max !== undefined && n > f.rules.max) return strings.form.numberMax(f.rules.max);
      return null;
    }
    default:
      return null;
  }
}

/** Fields that have list options to load: dropdowns and chips. */
export const listKeysOf = (form: FormDefinition): string[] => [
  ...new Set(
    form.fields
      .filter((f) => f.shown && (f.input === 'dropdown' || f.input === 'chips') && f.listKey)
      .map((f) => f.listKey as string),
  ),
];

export interface FormRowModel {
  key: string;
  label: string;
  fields: FieldDefinition[];
}

/** Fields that share a `group` sit in one row with the group label. Everything else is a row of its own. */
export function toRows(fields: FieldDefinition[]): FormRowModel[] {
  const rows: FormRowModel[] = [];
  for (const f of fields) {
    const last = rows[rows.length - 1];
    if (f.group && last && last.key.startsWith(`group:${f.group}:`)) {
      last.fields.push(f);
    } else {
      // The row number keeps keys unique when an admin drags a group's fields apart.
      rows.push({
        key: f.group ? `group:${f.group}:${rows.length}` : f.key,
        label: f.groupLabel ?? f.label,
        fields: [f],
      });
    }
  }
  return rows;
}

/** Tidies what was typed when the person leaves a field: "9840012345" becomes "98400 12345", "95L" becomes "₹95 lakh". */
export function tidy(f: FieldDefinition, value: FieldValue): FieldValue {
  if (typeof value !== 'string') return value;
  switch (f.input) {
    case 'mobile':
      return formatMobile(value);
    case 'number': {
      const text = value.replace(/,/g, '').trim();
      const n = Number(text);
      return text && Number.isFinite(n)
        ? n.toLocaleString('en-IN', { maximumFractionDigits: 6 })
        : value.trim();
    }
    case 'priceRange': {
      const parsed = parsePrice(value);
      return parsed ? formatPrice(parsed) : value.trim();
    }
    default:
      return value.trim();
  }
}
