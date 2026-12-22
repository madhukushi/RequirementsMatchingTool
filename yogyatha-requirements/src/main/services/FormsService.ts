import { countFormChanges } from '../../shared/formChanges';
import { cloneDefaultForm } from '../../shared/defaultForms';
import { formDefinitionSchema } from '../../shared/schemas';
import type { FormConfigRecord, FormDefinition, Party } from '../../shared/types';
import { writeAudit } from './audit';
import { nowIso, syncSoon, type ServiceContext } from './context';
import { ServiceError } from './errors';

export interface AdminFormView {
  published: FormDefinition;
  /** The unpublished edits, or null when there are none. */
  draft: FormDefinition | null;
  changes: number;
}

/** Form configuration: staff read the published form, admins edit a draft and publish it (docs/03 publishing rules). */
export class FormsService {
  constructor(private readonly ctx: ServiceContext) {}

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
    const row = this.row(party);
    const published = row?.published ?? cloneDefaultForm(party);
    return { published, draft: row?.draft ?? null, changes: countFormChanges(published, row?.draft ?? null) };
  }

  saveDraft(party: Party, definition: unknown): AdminFormView {
    const admin = this.ctx.session.requireAdmin();
    const row = this.row(party);
    if (!row) throw new ServiceError('NOT_FOUND', 'This form has not been set up yet.');

    const parsed = formDefinitionSchema.safeParse(definition);
    if (!parsed.success)
      throw new ServiceError('VALIDATION', parsed.error.issues[0]?.message ?? 'The form is not valid.');
    const draft = parsed.data;
    this.check(row.published, draft, party);

    const now = nowIso(this.ctx);
    this.ctx.cache.updateLocal('formConfig', { ...row, draft, updatedAt: now, updatedBy: admin.id }, now);
    syncSoon(this.ctx);
    return this.getAdmin(party);
  }

  /** Rules from docs/03: locked fields stay, keys are unique, and a key never changes its meaning. */
  private check(published: FormDefinition, draft: FormDefinition, party: Party): void {
    if (draft.party !== party) throw new ServiceError('VALIDATION', 'The form is for a different party.');
    const keys = new Set<string>();
    for (const f of draft.fields) {
      if (keys.has(f.key)) throw new ServiceError('VALIDATION', `The field "${f.key}" appears twice.`);
      keys.add(f.key);
    }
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
    }
  }

  discardDraft(party: Party): AdminFormView {
    const admin = this.ctx.session.requireAdmin();
    const row = this.row(party);
    if (row?.draft) {
      const now = nowIso(this.ctx);
      this.ctx.cache.updateLocal(
        'formConfig',
        { ...row, draft: null, updatedAt: now, updatedBy: admin.id },
        now,
      );
      syncSoon(this.ctx);
    }
    return this.getAdmin(party);
  }

  /** Makes the draft live for every computer: version + 1, draft cleared, audit entry written. */
  publish(party: Party): FormDefinition {
    const admin = this.ctx.session.requireAdmin();
    const row = this.row(party);
    if (!row?.draft) throw new ServiceError('VALIDATION', 'There are no changes to publish.');
    const now = nowIso(this.ctx);
    const published: FormDefinition = { ...row.draft, version: row.published.version + 1 };
    const changes = countFormChanges(row.published, row.draft);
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
    syncSoon(this.ctx);
    return published;
  }
}
