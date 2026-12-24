import { z } from 'zod';
import { normaliseText } from '../../shared/matching';
import { uniqueKey } from '../../shared/keys';
import type {
  FieldDefinition,
  ListMode,
  ListOptionRecord,
  ListRecord,
  Party,
  Requirement,
} from '../../shared/types';
import { writeAudit } from './audit';
import { nowIso, syncSoon, type ServiceContext } from './context';
import { ServiceError } from './errors';

export interface ListUse {
  party: Party;
  fieldLabel: string;
  input: FieldDefinition['input'];
}

export interface AdminListSummary {
  list: ListRecord;
  /** Options staff can pick. */
  options: number;
  /** Options typed by staff that wait for review. */
  pending: number;
  /** Form fields that take their options from this list, on the published and the draft forms. */
  uses: ListUse[];
  /** The list is used outside the form fields: the Stage choice in the header, or the call notes. */
  builtIn?: 'stage' | 'callNotes';
}

export interface AdminOption {
  option: ListOptionRecord;
  /** Live records that hold this option. */
  records: number;
  /** The first and last stage: they cannot be renamed, moved or deleted. */
  locked: boolean;
}

export interface PendingOption {
  option: ListOptionRecord;
  /** Live records whose text matches what staff typed. */
  records: number;
}

const idArg = z.string().min(1);
const labelArg = z.string().trim().min(1, 'Type a name').max(120, 'Use a shorter name');

export const createListSchema = z.object({ name: labelArg, allowNew: z.boolean().optional() });
export const renameListSchema = z.object({ listKey: idArg, name: labelArg });
export const allowNewSchema = z.object({ listKey: idArg, allowNew: z.boolean() });
export const addOptionSchema = z.object({ listKey: idArg, label: labelArg });
export const renameOptionSchema = z.object({ id: idArg, label: labelArg });
export const reorderSchema = z.object({ listKey: idArg, ids: z.array(idArg).max(5000) });
export const deleteOptionSchema = z.object({ id: idArg, replacementId: idArg.optional() });
export const mergePendingSchema = z.object({ id: idArg, intoId: idArg });

const builtInOf = (key: string): AdminListSummary['builtIn'] =>
  key === 'stages' ? 'stage' : key === 'callWith' ? 'callNotes' : undefined;

/** Admin editing of the dropdown lists (screen 13). Every method needs an admin, checked here and not in the window. */
export class ListsAdminService {
  constructor(private readonly ctx: ServiceContext) {}

  private lists(): ListRecord[] {
    return this.ctx.cache.list('lists');
  }

  private listOf(key: string): ListRecord {
    const list = this.lists().find((l) => l.key === key);
    if (!list) throw new ServiceError('NOT_FOUND', 'That list does not exist.');
    return list;
  }

  private optionsOf(listKey: string): ListOptionRecord[] {
    return this.ctx.cache
      .list('listOptions', { unordered: true })
      .filter((o) => o.listKey === listKey)
      .sort((a, b) => a.position - b.position);
  }

  private optionById(id: string): ListOptionRecord {
    const o = this.ctx.cache.get('listOptions', id);
    if (!o || o.deletedAt) throw new ServiceError('NOT_FOUND', 'That option does not exist.');
    return o;
  }

  /** Every field on a published or draft form that reads from the list. */
  private fieldsUsing(listKey: string): { party: Party; field: FieldDefinition }[] {
    const out: { party: Party; field: FieldDefinition }[] = [];
    for (const f of this.ctx.cache.list('formConfig')) {
      const seen = new Set<string>();
      for (const def of [f.published, f.draft]) {
        for (const field of def?.fields ?? []) {
          if (field.listKey === listKey && !seen.has(field.key)) {
            seen.add(field.key);
            out.push({ party: f.party, field });
          }
        }
      }
    }
    return out;
  }

  /** The first and last stage cannot be renamed, deleted or reordered (docs/07 section C). */
  private isLocked(o: ListOptionRecord): boolean {
    return o.listKey === 'stages' && o.meta['protected'] === true;
  }

  // ---- reading ----

  overview(): AdminListSummary[] {
    this.ctx.session.requireAdmin();
    return this.lists().map((list) => {
      const options = this.optionsOf(list.key).filter((o) => o.status !== 'archived');
      const uses = this.fieldsUsing(list.key).map(({ party, field }) => ({
        party,
        fieldLabel: field.label,
        input: field.input,
      }));
      return {
        list,
        options: options.filter((o) => o.status === 'active').length,
        pending: options.filter((o) => o.status === 'pending').length,
        uses,
        builtIn: builtInOf(list.key),
      };
    });
  }

  /** The options staff can pick, with how many records use each. */
  options(listKey: string): AdminOption[] {
    this.ctx.session.requireAdmin();
    this.listOf(listKey);
    const usage = this.usage(listKey);
    return this.optionsOf(listKey)
      .filter((o) => o.status === 'active')
      .map((option) => ({ option, records: usage.get(option.id) ?? 0, locked: this.isLocked(option) }));
  }

  pending(listKey: string): PendingOption[] {
    this.ctx.session.requireAdmin();
    this.listOf(listKey);
    const reqs = this.ctx.cache.list('requirements', { unordered: true });
    return this.optionsOf(listKey)
      .filter((o) => o.status === 'pending')
      .map((option) => ({ option, records: this.typedBy(listKey, option, reqs).length }));
  }

  // ---- how records refer to options ----

  /** Records that typed the text of a pending option and are not linked to a saved one. */
  private typedBy(listKey: string, option: ListOptionRecord, reqs: Requirement[]): Requirement[] {
    const needle = normaliseText(option.label);
    if (listKey === 'areas')
      return reqs.filter((r) => !r.locationId && normaliseText(r.locationText) === needle);
    if (listKey === 'builders')
      return reqs.filter((r) => !r.builderId && normaliseText(r.builderText ?? '') === needle);
    return reqs.filter((r) =>
      this.fieldsUsing(listKey).some(({ field }) => {
        const raw = field.storeIn === 'data' ? r.data[field.key] : undefined;
        return typeof raw === 'string' && normaliseText(raw) === needle;
      }),
    );
  }

  /** Live records per option id. Worked out from the data each time, never stored. */
  private usage(listKey: string): Map<string, number> {
    const counts = new Map<string, number>();
    const bump = (id: string | undefined) => {
      if (id) counts.set(id, (counts.get(id) ?? 0) + 1);
    };
    const options = this.optionsOf(listKey).filter((o) => o.status === 'active');
    const reqs = this.ctx.cache.list('requirements', { unordered: true });
    const byValue = new Map(options.map((o) => [o.value, o.id]));

    if (listKey === 'stages') {
      for (const r of reqs) bump(byValue.get(r.stage));
    } else if (listKey === 'callWith') {
      for (const n of this.ctx.cache.list('callNotes', { unordered: true })) bump(byValue.get(n.callWith));
    } else if (listKey === 'areas') {
      const ids = new Set(options.map((o) => o.id));
      for (const r of reqs) if (r.locationId && ids.has(r.locationId)) bump(r.locationId);
    } else if (listKey === 'builders') {
      const ids = new Set(options.map((o) => o.id));
      for (const r of reqs) if (r.builderId && ids.has(r.builderId)) bump(r.builderId);
    }

    // Fields that keep a choice in the record's data or in a column, for any other list.
    const fields = this.fieldsUsing(listKey).map((u) => u.field);
    if (fields.length > 0 && !['stages', 'callWith', 'areas', 'builders'].includes(listKey)) {
      const byTerm = new Map<string, string>();
      for (const o of options) for (const t of [o.label, ...o.aliases]) byTerm.set(normaliseText(t), o.id);
      for (const r of reqs) {
        const hit = new Set<string>();
        for (const f of fields) {
          const raw = this.rawOf(r, f);
          const values = Array.isArray(raw) ? raw : [raw];
          for (const v of values) {
            if (typeof v !== 'string') continue;
            const id = f.input === 'autoMatch' ? byTerm.get(normaliseText(v)) : byValue.get(v);
            if (id) hit.add(id);
          }
        }
        for (const id of hit) bump(id);
      }
    }
    return counts;
  }

  private rawOf(r: Requirement, f: FieldDefinition): unknown {
    if (f.storeIn === 'column') return (r as unknown as Record<string, unknown>)[f.columnName ?? f.key];
    if (f.storeIn === 'data') return r.data[f.key];
    return undefined;
  }

  /** Points every record that holds `from` at `to` (or clears it when `to` is null). Returns how many changed. */
  private reassign(listKey: string, from: ListOptionRecord, to: ListOptionRecord | null): number {
    const user = this.ctx.session.requireAdmin();
    const now = nowIso(this.ctx);
    const reqs = this.ctx.cache.list('requirements', { unordered: true });
    let changed = 0;
    const save = (r: Requirement, patch: Partial<Requirement>) => {
      this.ctx.cache.updateLocal('requirements', { ...r, ...patch, updatedAt: now, updatedBy: user.id }, now);
      changed += 1;
    };

    for (const r of reqs) {
      if (listKey === 'stages') {
        if (r.stage === from.value && to) save(r, { stage: to.value });
      } else if (listKey === 'areas') {
        if (r.locationId === from.id)
          save(r, to ? { locationId: to.id, locationText: to.label } : { locationId: undefined });
      } else if (listKey === 'builders') {
        if (r.builderId === from.id)
          save(r, to ? { builderId: to.id, builderText: to.label } : { builderId: undefined });
      } else {
        const data = { ...r.data };
        let touched = false;
        for (const { field } of this.fieldsUsing(listKey)) {
          if (field.storeIn !== 'data') continue;
          const raw = data[field.key];
          if (field.input === 'chips' && Array.isArray(raw) && raw.includes(from.value)) {
            const next = raw.filter((v) => v !== from.value);
            if (to && !next.includes(to.value)) next.push(to.value);
            if (next.length > 0) data[field.key] = next;
            else delete data[field.key];
            touched = true;
          } else if (field.input === 'dropdown' && raw === from.value) {
            if (to) data[field.key] = to.value;
            else delete data[field.key];
            touched = true;
          } else if (
            field.input === 'autoMatch' &&
            typeof raw === 'string' &&
            this.termsOf(from).includes(normaliseText(raw))
          ) {
            if (to) data[field.key] = to.label;
            touched = true;
          }
        }
        if (touched) save(r, { data });
      }
    }
    return changed;
  }

  private termsOf(o: ListOptionRecord): string[] {
    return [o.label, ...o.aliases].map(normaliseText);
  }

  // ---- lists ----

  createList(input: z.infer<typeof createListSchema>): ListRecord {
    const admin = this.ctx.session.requireAdmin();
    const name = input.name.trim();
    if (this.lists().some((l) => normaliseText(l.name) === normaliseText(name)))
      throw new ServiceError('VALIDATION', `There is already a list called "${name}".`);
    return this.addList(name, input.allowNew ?? false, input.allowNew ? 'autoMatch' : 'fixed', admin.id);
  }

  /** Used by the Add a field dialog too, so a field and its new list are saved together. */
  addList(name: string, allowNew: boolean, mode: ListMode, by: string): ListRecord {
    const now = nowIso(this.ctx);
    const used = new Set(this.ctx.cache.list('lists', { includeDeleted: true }).map((l) => l.key));
    const list: ListRecord = {
      id: this.ctx.newId(),
      version: 0,
      createdAt: now,
      updatedAt: now,
      updatedBy: by,
      key: uniqueKey(name, used, 'list'),
      name,
      allowNew,
      mode,
    };
    this.ctx.cache.createLocal('lists', list, now);
    writeAudit(this.ctx, 'update', 'lists', list.id, `Added the list "${name}"`);
    syncSoon(this.ctx);
    return list;
  }

  renameList(input: z.infer<typeof renameListSchema>): ListRecord {
    const admin = this.ctx.session.requireAdmin();
    const list = this.listOf(input.listKey);
    const name = input.name.trim();
    if (this.lists().some((l) => l.key !== list.key && normaliseText(l.name) === normaliseText(name)))
      throw new ServiceError('VALIDATION', `There is already a list called "${name}".`);
    const now = nowIso(this.ctx);
    const next = { ...list, name, updatedAt: now, updatedBy: admin.id };
    this.ctx.cache.updateLocal('lists', next, now);
    writeAudit(this.ctx, 'update', 'lists', list.id, `Renamed the list "${list.name}" to "${name}"`);
    syncSoon(this.ctx);
    return next;
  }

  setAllowNew(input: z.infer<typeof allowNewSchema>): ListRecord {
    const admin = this.ctx.session.requireAdmin();
    const list = this.listOf(input.listKey);
    if (list.mode !== 'autoMatch')
      throw new ServiceError('VALIDATION', 'Only a list used by an Auto-match field can learn new options.');
    const now = nowIso(this.ctx);
    const next = { ...list, allowNew: input.allowNew, updatedAt: now, updatedBy: admin.id };
    this.ctx.cache.updateLocal('lists', next, now);
    writeAudit(
      this.ctx,
      'update',
      'lists',
      list.id,
      `${input.allowNew ? 'Allowed' : 'Stopped'} staff adding options to "${list.name}"`,
    );
    syncSoon(this.ctx);
    return next;
  }

  // ---- options ----

  addOption(input: z.infer<typeof addOptionSchema>): ListOptionRecord {
    const admin = this.ctx.session.requireAdmin();
    const list = this.listOf(input.listKey);
    const label = input.label.trim();
    const all = this.optionsOf(list.key);
    const live = all.filter((o) => o.status !== 'archived');
    const needle = normaliseText(label);
    const clash = live.find((o) => o.status === 'active' && this.termsOf(o).includes(needle));
    if (clash) throw new ServiceError('VALIDATION', `"${clash.label}" is already on this list.`);

    const now = nowIso(this.ctx);
    // A new stage goes before the protected last one.
    const last = list.key === 'stages' ? live.filter((o) => o.status === 'active').at(-1) : undefined;
    const insertAt = last && this.isLocked(last) ? last.position : (live.at(-1)?.position ?? -1) + 1;
    const option: ListOptionRecord = {
      id: this.ctx.newId(),
      version: 0,
      createdAt: now,
      updatedAt: now,
      updatedBy: admin.id,
      listKey: list.key,
      label,
      value: uniqueKey(label, new Set(all.map((o) => o.value)), 'option'),
      position: insertAt,
      status: 'active',
      aliases: [],
      meta: list.key === 'stages' ? { waitingOn: 'team' } : {},
    };
    this.ctx.cache.batch(() => {
      if (last && this.isLocked(last)) {
        // Make room: the protected last stage and anything after it move down by one.
        for (const o of all.filter((x) => x.position >= insertAt)) {
          this.ctx.cache.updateLocal(
            'listOptions',
            { ...o, position: o.position + 1, updatedAt: now, updatedBy: admin.id },
            now,
          );
        }
      }
      this.ctx.cache.createLocal('listOptions', option, now);
      writeAudit(this.ctx, 'update', 'listOptions', option.id, `Added "${label}" to "${list.name}"`);
    });
    syncSoon(this.ctx);
    return option;
  }

  renameOption(input: z.infer<typeof renameOptionSchema>): ListOptionRecord {
    const admin = this.ctx.session.requireAdmin();
    const option = this.optionById(input.id);
    if (this.isLocked(option))
      throw new ServiceError('VALIDATION', `"${option.label}" is a fixed stage and cannot be renamed.`);
    const label = input.label.trim();
    const needle = normaliseText(label);
    const clash = this.optionsOf(option.listKey).find(
      (o) => o.id !== option.id && o.status === 'active' && this.termsOf(o).includes(needle),
    );
    if (clash) throw new ServiceError('VALIDATION', `"${clash.label}" is already on this list.`);
    const now = nowIso(this.ctx);
    // The value never changes, so records and forms keep pointing at the option.
    const next = { ...option, label, updatedAt: now, updatedBy: admin.id };
    this.ctx.cache.batch(() => {
      this.ctx.cache.updateLocal('listOptions', next, now);
      // Records of an areas or builders list show the label they were saved with, so keep them in step.
      if (option.listKey === 'areas' || option.listKey === 'builders') {
        for (const r of this.ctx.cache.list('requirements', { unordered: true })) {
          if (option.listKey === 'areas' && r.locationId === option.id)
            this.ctx.cache.updateLocal(
              'requirements',
              { ...r, locationText: label, updatedAt: now, updatedBy: admin.id },
              now,
            );
          if (option.listKey === 'builders' && r.builderId === option.id)
            this.ctx.cache.updateLocal(
              'requirements',
              { ...r, builderText: label, updatedAt: now, updatedBy: admin.id },
              now,
            );
        }
      }
      writeAudit(this.ctx, 'update', 'listOptions', option.id, `Renamed "${option.label}" to "${label}"`);
    });
    syncSoon(this.ctx);
    return next;
  }

  /** `ids` is the new order of the active options. The first and last stage must stay where they are. */
  reorder(input: z.infer<typeof reorderSchema>): AdminOption[] {
    const admin = this.ctx.session.requireAdmin();
    const list = this.listOf(input.listKey);
    const active = this.optionsOf(list.key).filter((o) => o.status === 'active');
    const sameSet =
      input.ids.length === active.length &&
      new Set(input.ids).size === active.length &&
      active.every((o) => input.ids.includes(o.id));
    if (!sameSet) throw new ServiceError('VALIDATION', 'The list changed. Open it again.');
    if (list.key === 'stages') {
      for (const o of active.filter((x) => this.isLocked(x))) {
        const was = active.indexOf(o);
        if (input.ids.indexOf(o.id) !== was)
          throw new ServiceError('VALIDATION', `"${o.label}" is a fixed stage and cannot be moved.`);
      }
    }
    const now = nowIso(this.ctx);
    const byId = new Map(active.map((o) => [o.id, o]));
    // Pending options keep their place after the active ones.
    const rest = this.optionsOf(list.key).filter((o) => o.status !== 'active');
    this.ctx.cache.batch(() => {
      input.ids.forEach((id, position) => {
        const o = byId.get(id) as ListOptionRecord;
        if (o.position !== position)
          this.ctx.cache.updateLocal(
            'listOptions',
            { ...o, position, updatedAt: now, updatedBy: admin.id },
            now,
          );
      });
      rest.forEach((o, i) => {
        const position = input.ids.length + i;
        if (o.position !== position)
          this.ctx.cache.updateLocal(
            'listOptions',
            { ...o, position, updatedAt: now, updatedBy: admin.id },
            now,
          );
      });
      writeAudit(this.ctx, 'update', 'lists', list.id, `Changed the order of "${list.name}"`);
    });
    syncSoon(this.ctx);
    return this.options(list.key);
  }

  /**
   * Removes an option. When records use it, the admin must name another option for them first.
   * Returns how many records moved to the replacement.
   */
  deleteOption(input: z.infer<typeof deleteOptionSchema>): number {
    const admin = this.ctx.session.requireAdmin();
    const option = this.optionById(input.id);
    if (this.isLocked(option))
      throw new ServiceError('VALIDATION', `"${option.label}" is a fixed stage and cannot be deleted.`);
    const used = this.usage(option.listKey).get(option.id) ?? 0;
    let replacement: ListOptionRecord | null = null;
    if (used > 0) {
      if (!input.replacementId)
        throw new ServiceError(
          'VALIDATION',
          `${used} records use "${option.label}". Choose a replacement first.`,
        );
      replacement = this.optionById(input.replacementId);
      if (
        replacement.id === option.id ||
        replacement.listKey !== option.listKey ||
        replacement.status !== 'active'
      )
        throw new ServiceError('VALIDATION', 'Choose another option from the same list as the replacement.');
    }
    const now = nowIso(this.ctx);
    let moved = 0;
    this.ctx.cache.batch(() => {
      if (used > 0) moved = this.reassign(option.listKey, option, replacement);
      this.ctx.cache.softDeleteLocal('listOptions', option.id, admin.id, now);
      writeAudit(
        this.ctx,
        'delete',
        'listOptions',
        option.id,
        replacement
          ? `Deleted "${option.label}" and moved ${moved} records to "${replacement.label}"`
          : `Deleted "${option.label}"`,
      );
    });
    syncSoon(this.ctx);
    return moved;
  }

  // ---- review of options typed by staff ----

  /** Adds a typed option to the list, and links the records that typed it. */
  approvePending(id: string): ListOptionRecord {
    const admin = this.ctx.session.requireAdmin();
    const option = this.optionById(id);
    if (option.status !== 'pending') throw new ServiceError('VALIDATION', 'This option is already reviewed.');
    const now = nowIso(this.ctx);
    const active = this.optionsOf(option.listKey).filter((o) => o.status === 'active');
    const next: ListOptionRecord = {
      ...option,
      status: 'active',
      value: uniqueKey(option.label, new Set(this.optionsOf(option.listKey).map((o) => o.value)), 'option'),
      position: (active.at(-1)?.position ?? -1) + 1,
      updatedAt: now,
      updatedBy: admin.id,
    };
    this.ctx.cache.batch(() => {
      for (const r of this.typedBy(
        option.listKey,
        option,
        this.ctx.cache.list('requirements', { unordered: true }),
      )) {
        const patch: Partial<Requirement> =
          option.listKey === 'areas' ? { locationId: option.id } : { builderId: option.id };
        if (option.listKey === 'areas' || option.listKey === 'builders')
          this.ctx.cache.updateLocal(
            'requirements',
            { ...r, ...patch, updatedAt: now, updatedBy: admin.id },
            now,
          );
      }
      this.ctx.cache.updateLocal('listOptions', next, now);
      writeAudit(this.ctx, 'update', 'listOptions', option.id, `Added "${option.label}" to the list`);
    });
    syncSoon(this.ctx);
    return next;
  }

  /** The typed text was a spelling of an option already on the list: keep it as an alias and fix the records. */
  mergePending(input: z.infer<typeof mergePendingSchema>): number {
    const admin = this.ctx.session.requireAdmin();
    const option = this.optionById(input.id);
    const target = this.optionById(input.intoId);
    if (option.status !== 'pending' || target.status !== 'active' || option.listKey !== target.listKey)
      throw new ServiceError('VALIDATION', 'Choose an option from the same list to merge into.');
    const now = nowIso(this.ctx);
    let fixed = 0;
    this.ctx.cache.batch(() => {
      const reqs = this.ctx.cache.list('requirements', { unordered: true });
      for (const r of this.typedBy(option.listKey, option, reqs)) {
        let patch: Partial<Requirement>;
        if (option.listKey === 'areas') patch = { locationId: target.id, locationText: target.label };
        else if (option.listKey === 'builders') patch = { builderId: target.id, builderText: target.label };
        else {
          const data = { ...r.data };
          for (const { field } of this.fieldsUsing(option.listKey))
            if (field.storeIn === 'data' && typeof data[field.key] === 'string')
              data[field.key] = target.label;
          patch = { data };
        }
        this.ctx.cache.updateLocal(
          'requirements',
          { ...r, ...patch, updatedAt: now, updatedBy: admin.id },
          now,
        );
        fixed += 1;
      }
      if (!this.termsOf(target).includes(normaliseText(option.label))) {
        this.ctx.cache.updateLocal(
          'listOptions',
          { ...target, aliases: [...target.aliases, option.label], updatedAt: now, updatedBy: admin.id },
          now,
        );
      }
      this.ctx.cache.softDeleteLocal('listOptions', option.id, admin.id, now);
      writeAudit(
        this.ctx,
        'update',
        'listOptions',
        option.id,
        `Merged "${option.label}" into "${target.label}" (${fixed} records)`,
      );
    });
    syncSoon(this.ctx);
    return fixed;
  }
}
