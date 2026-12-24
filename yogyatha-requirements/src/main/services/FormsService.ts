import { z } from 'zod';
import { countFormChanges } from '../../shared/formChanges';
import { cloneDefaultForm } from '../../shared/defaultForms';
import { uniqueKey } from '../../shared/keys';
import { formDefinitionSchema, partySchema } from '../../shared/schemas';
import type { FieldDefinition, FormConfigRecord, FormDefinition, InputType, Party } from '../../shared/types';
import { writeAudit } from './audit';
import { nowIso, syncSoon, type ServiceContext } from './context';
import { ServiceError } from './errors';
import { ListsAdminService } from './ListsAdminService';

export interface AdminFormView {
  published: FormDefinition;
  /** The unpublished edits, or null when there are none. */
  draft: FormDefinition | null;
  changes: number;
}

/** The three forms for the admin screen, and the number the header shows ("N changes not published"). */
export interface AdminForms {
  forms: Record<Party, AdminFormView>;
  changes: number;
  /** When each form was last published, for "published 20 Dec". */
  publishedAt: Record<Party, string>;
}

/** The twelve kinds of answer an admin can add (screen 12). */
export const addableInputs = [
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
] as const satisfies readonly InputType[];

export const addFieldSchema = z.object({
  parties: z.array(partySchema).min(1, 'Choose at least one form').max(3),
  label: z.string().trim().min(1, 'Type a label for the field').max(80, 'Use a shorter label'),
  input: z.enum(addableInputs),
  required: z.boolean().optional(),
  /** An existing list, for a Dropdown or an Auto-match list. */
  listKey: z.string().optional(),
  /** Make a new, empty list named after the label. */
  newList: z.boolean().optional(),
});
export type AddFieldInput = z.infer<typeof addFieldSchema>;

const parties: readonly Party[] = ['buyer', 'seller', 'builder'];

/** Names the record itself already uses, so a field key can never collide with a column. */
const reservedKeys = [
  'id',
  'number',
  'party',
  'name',
  'location',
  'locationText',
  'locationId',
  'gpsUrl',
  'builder',
  'builderText',
  'builderId',
  'contact',
  'altContact',
  'stage',
  'waitingOn',
  'handledBy',
  'followUpOn',
  'data',
  'version',
  'formVersion',
  'photos',
];

const needsList = (input: InputType) => input === 'dropdown' || input === 'autoMatch' || input === 'chips';

/** Form configuration: staff read the published form, admins edit a draft and publish it (docs/03 publishing rules). */
export class FormsService {
  private readonly listsAdmin: ListsAdminService;

  constructor(private readonly ctx: ServiceContext) {
    this.listsAdmin = new ListsAdminService(ctx);
  }

  private row(party: Party): FormConfigRecord | undefined {
    return this.ctx.cache.list('formConfig').find((f) => f.party === party);
  }

  /** The live form. Staff never see a draft. */
  get(party: Party): FormDefinition {
    this.ctx.session.requireUser();
    return this.row(party)?.published ?? cloneDefaultForm(party);
  }

  getAdmin(party: Party): AdminFormView {
    this.ctx.session.requireAdmin();
    return this.view(party);
  }

  private view(party: Party): AdminFormView {
    const row = this.row(party);
    const published = row?.published ?? cloneDefaultForm(party);
    return { published, draft: row?.draft ?? null, changes: countFormChanges(published, row?.draft ?? null) };
  }

  /** All three forms with their drafts. */
  adminAll(): AdminForms {
    this.ctx.session.requireAdmin();
    return this.all();
  }

  private all(): AdminForms {
    const forms = Object.fromEntries(parties.map((p) => [p, this.view(p)])) as Record<Party, AdminFormView>;
    const publishedAt = Object.fromEntries(parties.map((p) => [p, this.row(p)?.publishedAt ?? ''])) as Record<
      Party,
      string
    >;
    return { forms, changes: parties.reduce((n, p) => n + forms[p].changes, 0), publishedAt };
  }

  saveDraft(party: Party, definition: unknown): AdminFormView {
    this.saveDrafts([definition]);
    return this.getAdmin(party);
  }

  /** Saves the drafts of one or more forms together: all of them are valid, or none is saved. */
  saveDrafts(definitions: unknown[]): AdminForms {
    const admin = this.ctx.session.requireAdmin();
    const parsed = definitions.map((d) => {
      const r = formDefinitionSchema.safeParse(d);
      if (!r.success)
        throw new ServiceError('VALIDATION', r.error.issues[0]?.message ?? 'The form is not valid.');
      return r.data;
    });
    const seen = new Set<Party>();
    for (const draft of parsed) {
      if (seen.has(draft.party)) throw new ServiceError('VALIDATION', 'A form was sent twice.');
      seen.add(draft.party);
      const row = this.row(draft.party);
      if (!row) throw new ServiceError('NOT_FOUND', 'This form has not been set up yet.');
      this.check(row.published, draft, draft.party);
    }

    const now = nowIso(this.ctx);
    this.ctx.cache.batch(() => {
      for (const draft of parsed) {
        const row = this.row(draft.party) as FormConfigRecord;
        // A draft that matches the live form again (the admin undid their edits) is no draft at all.
        const keep = countFormChanges(row.published, draft) > 0 ? draft : null;
        this.ctx.cache.updateLocal(
          'formConfig',
          { ...row, draft: keep, updatedAt: now, updatedBy: admin.id },
          now,
        );
      }
    });
    syncSoon(this.ctx);
    return this.all();
  }

  /** The key every new field gets: made from its label, and never one that any form or record has used. */
  private usedKeys(): Set<string> {
    const used = new Set<string>(reservedKeys);
    for (const f of this.ctx.cache.list('formConfig', { includeDeleted: true }))
      for (const def of [f.published, f.draft]) for (const field of def?.fields ?? []) used.add(field.key);
    for (const r of this.ctx.cache.list('requirements', { includeDeleted: true, unordered: true }))
      for (const key of Object.keys(r.data)) used.add(key);
    return used;
  }

  /** Adds a new field to the drafts of the chosen forms. The list for a Dropdown can be created in the same step. */
  addField(input: AddFieldInput): AdminForms {
    const admin = this.ctx.session.requireAdmin();
    const label = input.label.trim();

    for (const party of input.parties) {
      const def = this.view(party);
      const fields = (def.draft ?? def.published).fields;
      if (fields.some((f) => f.label.trim().toLowerCase() === label.toLowerCase()))
        throw new ServiceError('VALIDATION', `The ${party} form already has a field called "${label}".`);
      if (input.input === 'photos' && fields.some((f) => f.input === 'photos'))
        throw new ServiceError('VALIDATION', `The ${party} form already has photos.`);
    }
    if (needsList(input.input) && !input.listKey && !input.newList)
      throw new ServiceError('VALIDATION', 'Choose where the options come from.');
    const existing = input.listKey
      ? this.ctx.cache.list('lists').find((l) => l.key === input.listKey)
      : undefined;
    if (input.listKey && !existing) throw new ServiceError('NOT_FOUND', 'That list does not exist.');

    const key = uniqueKey(label, this.usedKeys(), 'field');
    const now = nowIso(this.ctx);
    this.ctx.cache.batch(() => {
      let listKey = existing?.key;
      if (needsList(input.input)) {
        if (!listKey) {
          const created = this.listsAdmin.addList(
            label,
            input.input === 'autoMatch',
            input.input === 'autoMatch' ? 'autoMatch' : 'fixed',
            admin.id,
          );
          listKey = created.key;
        } else if (input.input === 'autoMatch' && existing && existing.mode !== 'autoMatch') {
          // Auto-match needs a list that can take typed text.
          this.ctx.cache.updateLocal(
            'lists',
            { ...existing, mode: 'autoMatch', updatedAt: now, updatedBy: admin.id },
            now,
          );
        }
      }

      const field: FieldDefinition = {
        key,
        label,
        input: input.input,
        required: input.required === true,
        shown: true,
        ...(listKey ? { listKey } : {}),
        ...(input.input === 'autoMatch' ? { allowNew: true } : {}),
        ...(input.input === 'mobile' ? { rules: { digits: 10 } } : {}),
        ...(input.input === 'shortText' || input.input === 'longText' ? { aiSearchable: true } : {}),
        storeIn: input.input === 'photos' ? 'none' : 'data',
      };

      for (const party of input.parties) {
        const view = this.view(party);
        const base = structuredClone(view.draft ?? view.published);
        base.fields.push(field);
        const row = this.row(party) as FormConfigRecord;
        this.ctx.cache.updateLocal(
          'formConfig',
          { ...row, draft: base, updatedAt: now, updatedBy: admin.id },
          now,
        );
      }
    });
    syncSoon(this.ctx);
    return this.all();
  }

  /** Rules from docs/03: locked fields stay, keys are unique, and a key never changes its meaning. */
  private check(published: FormDefinition, draft: FormDefinition, party: Party): void {
    if (draft.party !== party) throw new ServiceError('VALIDATION', 'The form is for a different party.');
    const keys = new Set<string>();
    const labels = new Set<string>();
    const lists = new Set(this.ctx.cache.list('lists').map((l) => l.key));
    let photos = 0;
    for (const f of draft.fields) {
      if (keys.has(f.key)) throw new ServiceError('VALIDATION', `The field "${f.key}" appears twice.`);
      keys.add(f.key);
      const label = f.label.trim().toLowerCase();
      if (labels.has(label))
        throw new ServiceError(
          'VALIDATION',
          `Two fields are called "${f.label}". Give each field its own label.`,
        );
      labels.add(label);
      if (needsList(f.input) && (!f.listKey || !lists.has(f.listKey)))
        throw new ServiceError('VALIDATION', `Choose the list for "${f.label}".`);
      if (f.input === 'photos') {
        photos += 1;
        if (f.storeIn !== 'none')
          throw new ServiceError('VALIDATION', 'Photos are kept in the Photos table, not in the record.');
      }
    }
    if (photos > 1) throw new ServiceError('VALIDATION', 'A form can have only one photos field.');

    for (const old of published.fields) {
      const now = draft.fields.find((f) => f.key === old.key);
      if (old.locked) {
        if (!now)
          throw new ServiceError(
            'VALIDATION',
            `"${old.label}" is needed on every form and cannot be removed.`,
          );
        if (!now.shown || !now.locked) {
          throw new ServiceError(
            'VALIDATION',
            `"${old.label}" is needed on every form and cannot be hidden.`,
          );
        }
        if (now.required !== old.required)
          throw new ServiceError('VALIDATION', `"${old.label}" is needed on every form and stays required.`);
      }
      if (now && now.input !== old.input) {
        throw new ServiceError(
          'VALIDATION',
          `"${old.label}" cannot change its input type. Add a new field instead.`,
        );
      }
      if (now && now.storeIn !== old.storeIn) {
        throw new ServiceError(
          'VALIDATION',
          `"${old.label}" keeps its saved data where it is and cannot move.`,
        );
      }
      if (now && now.listKey !== old.listKey) {
        throw new ServiceError(
          'VALIDATION',
          `"${old.label}" keeps its saved choices and cannot take its options from another list.`,
        );
      }
    }
  }

  discardDraft(party: Party): AdminFormView {
    this.discardAll([party]);
    return this.getAdmin(party);
  }

  /** Throws away the unpublished edits of the given forms (all three when none is named). */
  discardAll(only?: Party[]): AdminForms {
    const admin = this.ctx.session.requireAdmin();
    const now = nowIso(this.ctx);
    this.ctx.cache.batch(() => {
      for (const party of only ?? parties) {
        const row = this.row(party);
        if (row?.draft)
          this.ctx.cache.updateLocal(
            'formConfig',
            { ...row, draft: null, updatedAt: now, updatedBy: admin.id },
            now,
          );
      }
    });
    syncSoon(this.ctx);
    return this.all();
  }

  /** Makes the draft live for every computer: version + 1, draft cleared, audit entry written. */
  publish(party: Party): FormDefinition {
    this.publishAll([party]);
    return this.get(party);
  }

  /** Publishes every form that has changes (or only the named ones). */
  publishAll(only?: Party[]): AdminForms {
    const admin = this.ctx.session.requireAdmin();
    const targets = (only ?? parties).filter((p) => this.row(p)?.draft);
    if (targets.length === 0) throw new ServiceError('VALIDATION', 'There are no changes to publish.');
    const now = nowIso(this.ctx);
    this.ctx.cache.batch(() => {
      for (const party of targets) {
        const row = this.row(party) as FormConfigRecord;
        const draft = row.draft as FormDefinition;
        const published: FormDefinition = { ...draft, version: row.published.version + 1 };
        const changes = countFormChanges(row.published, draft);
        this.ctx.cache.updateLocal(
          'formConfig',
          {
            ...row,
            published,
            draft: null,
            publishedAt: now,
            publishedBy: admin.id,
            updatedAt: now,
            updatedBy: admin.id,
          },
          now,
        );
        writeAudit(
          this.ctx,
          'publishForm',
          'formConfig',
          row.id,
          `Published the ${party} form, version ${published.version} (${changes} changes)`,
        );
      }
    });
    syncSoon(this.ctx);
    return this.all();
  }
}
