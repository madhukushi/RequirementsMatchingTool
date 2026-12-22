import { z } from 'zod';
import {
  partySchema,
  requirementDraftSchema,
  requirementSchema,
  requirementValuesSchema,
  waitingOnSchema,
  type RequirementDraft,
  type RequirementValues,
} from '../../shared/schemas';
import { normaliseText } from '../../shared/matching';
import type { Party, Requirement } from '../../shared/types';
import { waitingOnForStage } from '../../shared/waitingOn';
import { provisionalNumberPrefix, OfflineError } from '../storage/StorageAdapter';
import { writeAudit } from './audit';
import { nowIso, syncSoon, type ServiceContext } from './context';
import { ServiceError } from './errors';
import type { ListsService } from './ListsService';

export const purgeAfterDays = 30;

export const requirementQuerySchema = z
  .object({
    party: partySchema.optional(),
    stage: z.string().optional(),
    handledBy: z.string().optional(),
    waitingOn: waitingOnSchema.optional(),
    locationId: z.string().optional(),
    propertyType: z.string().optional(),
    /** Matches name, record number, location and contact. */
    search: z.string().optional(),
  })
  .default({});
export type RequirementQuery = z.infer<typeof requirementQuerySchema>;

export const saveDraftSchema = z.object({ id: z.string().min(1).optional(), values: requirementDraftSchema });
export type SaveDraftInput = z.infer<typeof saveDraftSchema>;

export const saveChangesSchema = z.object({
  id: z.string().min(1).optional(),
  /** The version the user opened. A different current version means someone else saved in between. */
  baseVersion: z.number().int().min(0).optional(),
  /** Save anyway after the "this record changed" warning. */
  force: z.boolean().optional(),
  values: requirementValuesSchema,
});
export type SaveChangesInput = z.input<typeof saveChangesSchema>;
/** Same schema, used by the IPC handler so the form values are checked before they reach the service. */
export const saveChangesSchemaForIpc = saveChangesSchema;

export interface OpenedRequirement {
  requirement: Requirement | null;
  draft: {
    values: RequirementDraft;
    baseVersion: number;
    startedAt: string;
    updatedAt: string;
    /** The shared record changed after the draft began, so Save changes must warn first. */
    stale: boolean;
  } | null;
  /** Edits on this PC that are not in the shared database yet. */
  unsynced: boolean;
}

export interface DraftSummary {
  id: string;
  name: string;
  isNew: boolean;
  updatedAt: string;
}

export interface DeletedRequirement {
  requirement: Requirement;
  purgeAt: string;
}

const dayMs = 24 * 60 * 60 * 1000;

export class RequirementsService {
  constructor(
    private readonly ctx: ServiceContext,
    private readonly lists: ListsService,
  ) {}

  list(query: unknown = {}): Requirement[] {
    this.ctx.session.requireUser();
    const q = requirementQuerySchema.parse(query);
    const needle = q.search ? normaliseText(q.search) : '';
    return this.ctx.cache
      .list('requirements')
      .filter((r) => {
        if (q.party && r.party !== q.party) return false;
        if (q.stage && r.stage !== q.stage) return false;
        if (q.handledBy && r.handledBy !== q.handledBy) return false;
        if (q.waitingOn && r.waitingOn !== q.waitingOn) return false;
        if (q.locationId && r.locationId !== q.locationId) return false;
        if (q.propertyType && r.data['propertyType'] !== q.propertyType) return false;
        if (needle) {
          const hay = normaliseText(`${r.name} ${r.number} ${r.locationText} ${r.contact}`);
          if (!hay.includes(needle)) return false;
        }
        return true;
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.number.localeCompare(a.number));
  }

  /** The record, plus its draft on this PC if there is one. */
  get(id: string): OpenedRequirement {
    this.ctx.session.requireUser();
    const requirement = this.ctx.cache.get('requirements', id);
    const draft = this.ctx.cache.getDraft('requirements', id);
    if (!requirement && !draft) throw new ServiceError('NOT_FOUND', 'This requirement no longer exists.');
    if (requirement?.deletedAt && !this.ctx.session.isRole('admin')) {
      throw new ServiceError('NOT_FOUND', 'This requirement no longer exists.');
    }
    return {
      requirement,
      draft: draft
        ? {
            values: requirementDraftSchema.parse(draft.body),
            baseVersion: draft.baseVersion,
            startedAt: draft.startedAt,
            updatedAt: draft.updatedAt,
            stale: requirement ? requirement.version !== draft.baseVersion : false,
          }
        : null,
      unsynced: this.ctx.cache.hasPending('requirements', id),
    };
  }

  /** Drafts on this PC, for the "Draft on this PC" badge. */
  drafts(): DraftSummary[] {
    this.ctx.session.requireUser();
    return this.ctx.cache.listDrafts('requirements').map((d) => {
      const req = this.ctx.cache.get('requirements', d.id);
      const values = requirementDraftSchema.safeParse(d.body);
      return {
        id: d.id,
        name: (values.success ? values.data.name : undefined) || req?.name || '',
        isNew: !req,
        updatedAt: d.updatedAt,
      };
    });
  }

  /**
   * Save: keeps the form on this PC only. Nothing goes to the outbox or the shared database.
   * For a new requirement the draft gets an id now, and the same id is used when the record is shared.
   */
  saveDraft(input: unknown): { id: string; savedAt: string } {
    this.ctx.session.requireUser();
    const { id: given, values } = saveDraftSchema.parse(input);
    const id = given ?? this.ctx.newId();
    const existing = this.ctx.cache.get('requirements', id);
    if (existing?.deletedAt) throw new ServiceError('NOT_FOUND', 'This requirement was deleted.');
    const savedAt = nowIso(this.ctx);
    this.ctx.cache.saveDraft('requirements', id, values, existing?.version ?? 0, savedAt);
    return { id, savedAt };
  }

  discardDraft(id: string): void {
    this.ctx.session.requireUser();
    this.ctx.cache.deleteDraft('requirements', id);
  }

  /**
   * Save changes: writes the record to this PC and queues it for the shared database, then starts a sync.
   * Throws STALE when the record changed since the user opened it, unless `force` is set.
   */
  saveChanges(input: unknown): Requirement {
    const user = this.ctx.session.requireUser();
    const parsed = saveChangesSchema.safeParse(input);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      throw new ServiceError('VALIDATION', issue?.message ?? 'Check the form and try again.');
    }
    const { id: givenId, baseVersion, force, values } = parsed.data;
    const existing = givenId ? this.ctx.cache.get('requirements', givenId) : null;
    if (existing?.deletedAt) throw new ServiceError('NOT_FOUND', 'This requirement was deleted.');

    if (existing && baseVersion !== undefined && baseVersion !== existing.version && !force) {
      throw new ServiceError('STALE', 'This requirement was changed by someone else while you were editing.');
    }

    const now = nowIso(this.ctx);
    const links = this.linkValues(values);
    const stage = this.stageOption(values.stage);
    const formVersion = this.formVersion(values.party, values.formVersion);

    let saved: Requirement;
    if (existing) {
      const stageChanged = values.stage !== existing.stage;
      const waitingChosen = values.waitingOn !== undefined && values.waitingOn !== existing.waitingOn;
      const waitingOn =
        stageChanged && !waitingChosen ? waitingOnForStage(stage) : (values.waitingOn ?? existing.waitingOn);
      // Optional fields are rebuilt from the form, so clearing one (or unlinking a location) really clears it.
      const {
        locationId: _loc,
        builderId: _builderId,
        builderText: _builderText,
        gpsUrl: _gps,
        altContact: _alt,
        ...kept
      } = existing;
      saved = requirementSchema.parse({
        ...kept,
        ...this.fields(values, links),
        waitingOn,
        formVersion,
        // The record keeps the version it was opened at. The shared database raises it by one when it is pushed.
        version: existing.version,
        updatedAt: now,
        updatedBy: user.id,
      });
      this.ctx.cache.updateLocal('requirements', saved, now);
      writeAudit(this.ctx, 'update', 'requirements', saved.id, `Updated ${saved.name} (${saved.number})`);
    } else {
      const id = givenId ?? this.ctx.newId();
      saved = requirementSchema.parse({
        id,
        version: 0,
        createdAt: now,
        updatedAt: now,
        updatedBy: user.id,
        number: `${provisionalNumberPrefix}${id.slice(-4).toUpperCase()}`,
        ...this.fields(values, links),
        waitingOn: values.waitingOn ?? waitingOnForStage(stage),
        formVersion,
      });
      this.ctx.cache.createLocal('requirements', saved, now);
      writeAudit(
        this.ctx,
        'create',
        'requirements',
        saved.id,
        `Created ${saved.name} (waiting for a record number)`,
      );
    }

    this.ctx.cache.deleteDraft('requirements', saved.id);
    syncSoon(this.ctx);
    return saved;
  }

  /** Soft delete: the record is hidden and can be restored by an admin for 30 days. */
  softDelete(id: string): void {
    const user = this.ctx.session.requireUser();
    const req = this.ctx.cache.get('requirements', id);
    if (!req || req.deletedAt) throw new ServiceError('NOT_FOUND', 'This requirement no longer exists.');
    this.ctx.cache.softDeleteLocal('requirements', id, user.id, nowIso(this.ctx));
    this.ctx.cache.deleteDraft('requirements', id);
    writeAudit(this.ctx, 'delete', 'requirements', id, `Deleted ${req.name}'s requirement (${req.number})`);
    syncSoon(this.ctx);
  }

  restore(id: string): Requirement {
    this.ctx.session.requireAdmin();
    const req = this.ctx.cache.get('requirements', id);
    if (!req?.deletedAt) throw new ServiceError('NOT_FOUND', 'This requirement is not in the recycle list.');
    this.ctx.cache.restoreLocal('requirements', id, nowIso(this.ctx));
    writeAudit(this.ctx, 'restore', 'requirements', id, `Restored ${req.name}'s requirement (${req.number})`);
    syncSoon(this.ctx);
    return this.ctx.cache.get('requirements', id) as Requirement;
  }

  /** Admin only: deleted records, with the day they will be removed for good. */
  listDeleted(): DeletedRequirement[] {
    this.ctx.session.requireAdmin();
    return this.ctx.cache
      .list('requirements', { onlyDeleted: true })
      .map((requirement) => ({
        requirement,
        purgeAt: new Date(
          new Date(requirement.deletedAt as string).getTime() + purgeAfterDays * dayMs,
        ).toISOString(),
      }))
      .sort((a, b) => a.purgeAt.localeCompare(b.purgeAt));
  }

  /**
   * Removes records deleted more than 30 days ago, with their call notes and photos, and logs each one.
   * Needs the shared database, so it skips quietly while offline and tries again next time (docs/07 section C).
   */
  async purgeExpired(): Promise<number> {
    this.ctx.session.requireAdmin();
    const cutoff = this.ctx.clock().getTime() - purgeAfterDays * dayMs;
    const expired = this.ctx.cache
      .list('requirements', { onlyDeleted: true })
      .filter((r) => new Date(r.deletedAt as string).getTime() <= cutoff);

    let purged = 0;
    for (const req of expired) {
      try {
        const notes = this.ctx.cache
          .list('callNotes', { includeDeleted: true })
          .filter((n) => n.requirementId === req.id);
        const photos = this.ctx.cache
          .list('photos', { includeDeleted: true })
          .filter((p) => p.requirementId === req.id);
        for (const photo of photos) {
          await this.ctx.adapter.deleteFile(photo.driveFileId);
          if (photo.thumbDriveFileId) await this.ctx.adapter.deleteFile(photo.thumbDriveFileId);
          await this.ctx.adapter.purge('photos', photo.id);
          this.ctx.cache.removeRecord('photos', photo.id);
        }
        for (const note of notes) {
          await this.ctx.adapter.purge('callNotes', note.id);
          this.ctx.cache.removeRecord('callNotes', note.id);
        }
        await this.ctx.adapter.purge('requirements', req.id);
        this.ctx.cache.removeRecord('requirements', req.id);
        writeAudit(
          this.ctx,
          'purge',
          'requirements',
          req.id,
          `Permanently removed ${req.name}'s requirement (${req.number})`,
        );
        purged += 1;
      } catch (err) {
        if (err instanceof OfflineError) break;
        throw err;
      }
    }
    if (purged > 0) syncSoon(this.ctx);
    return purged;
  }

  // ---- helpers ----

  /** The values that become columns on the record. Typed location and builder text is linked to saved options. */
  private fields(values: RequirementValues, links: ReturnType<RequirementsService['linkValues']>) {
    return {
      party: values.party as Party,
      name: links.name,
      ...(links.nameId ? { builderId: links.nameId } : {}),
      locationText: links.locationText,
      ...(links.locationId ? { locationId: links.locationId } : {}),
      ...(values.gpsUrl ? { gpsUrl: values.gpsUrl } : {}),
      ...(values.party !== 'builder' && links.builderText
        ? { builderText: links.builderText, ...(links.builderId ? { builderId: links.builderId } : {}) }
        : {}),
      contact: values.contact,
      ...(values.altContact ? { altContact: values.altContact } : {}),
      stage: values.stage,
      handledBy: values.handledBy,
      data: values.data,
    };
  }

  private linkValues(values: RequirementValues) {
    const area = this.lists.linkTyped('areas', values.locationText);
    const builder =
      values.party !== 'builder' && values.builderText
        ? this.lists.linkTyped('builders', values.builderText)
        : undefined;
    // For a builder record the name is the builder. It links to the registered builder when there is one.
    const named = values.party === 'builder' ? this.lists.linkTyped('builders', values.name) : undefined;
    return {
      name: named?.label ?? values.name,
      nameId: named?.id,
      locationText: area?.label ?? values.locationText.trim(),
      locationId: area?.id,
      builderText: builder?.label ?? values.builderText?.trim(),
      builderId: builder?.id,
    };
  }

  private stageOption(value: string) {
    return this.ctx.cache
      .list('listOptions')
      .find((o) => o.listKey === 'stages' && o.value === value && !o.deletedAt);
  }

  private formVersion(party: Party, given: number): number {
    if (given > 0) return given;
    return this.ctx.cache.list('formConfig').find((f) => f.party === party)?.published.version ?? 1;
  }
}
