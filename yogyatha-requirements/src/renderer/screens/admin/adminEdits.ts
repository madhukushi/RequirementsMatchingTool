import type { AdminForms } from '../../../shared/ipc';
import type { FieldDefinition, FormDefinition, InputType, Party } from '../../../shared/types';

export const parties: readonly Party[] = ['buyer', 'seller', 'builder'];

/** The form the admin is editing: the draft when there is one, otherwise what staff see now. A copy, so it can be changed. */
export function working(forms: AdminForms, party: Party): FormDefinition {
  const view = forms.forms[party];
  return structuredClone(view.draft ?? view.published);
}

/**
 * What a change to one field also changes on the other forms. Wording, hint, list column and AI search are the same
 * field everywhere. Required and Shown belong to each form. A form that words the field differently on purpose (the
 * Builder form calls the name field "Builder") is left alone.
 */
const sharedProps = ['label', 'hint', 'rules', 'showInList', 'aiSearchable'] as const;

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** Applies `patch` to a field. Returns the definitions that changed, ready to save together. */
export function patchField(
  forms: AdminForms,
  party: Party,
  key: string,
  patch: Partial<FieldDefinition>,
): FormDefinition[] {
  const out: FormDefinition[] = [];
  const mine = working(forms, party);
  const field = mine.fields.find((f) => f.key === key);
  if (!field) return out;
  const before = { ...field };
  Object.assign(field, patch);
  out.push(mine);

  const shared = sharedProps.filter((p) => p in patch);
  if (shared.length === 0) return out;
  for (const other of parties) {
    if (other === party) continue;
    const def = working(forms, other);
    const twin = def.fields.find((f) => f.key === key);
    if (!twin) continue;
    let changed = false;
    for (const p of shared) {
      if (same(twin[p], before[p])) {
        (twin as unknown as Record<string, unknown>)[p] = patch[p];
        changed = true;
      }
    }
    if (changed) out.push(def);
  }
  return out;
}

/** Moves the field `from` to where the field `to` is. */
export function moveField(def: FormDefinition, from: string, to: string): FormDefinition {
  const next = structuredClone(def);
  const a = next.fields.findIndex((f) => f.key === from);
  const b = next.fields.findIndex((f) => f.key === to);
  if (a < 0 || b < 0 || a === b) return def;
  const [item] = next.fields.splice(a, 1);
  next.fields.splice(b, 0, item as FieldDefinition);
  return next;
}

/** Takes the field off the form. Answers already saved on records stay (docs/03 publishing rule 4). */
export function removeField(def: FormDefinition, key: string): FormDefinition {
  return { ...def, fields: def.fields.filter((f) => f.key !== key) };
}

/** A copy of the field at the end of another form's fields. */
export function copyField(def: FormDefinition, field: FieldDefinition): FormDefinition {
  return { ...structuredClone(def), fields: [...def.fields.map((f) => ({ ...f })), { ...field }] };
}

/** The kinds of answer a person can pick when adding a field, in the order of the design (screen 12). */
export const addableTypes: readonly InputType[] = [
  'shortText',
  'longText',
  'number',
  'priceRange',
  'mobile',
  'dropdown',
  'autoMatch',
  'mapLink',
  'date',
  'yesNo',
  'photos',
  'file',
];
