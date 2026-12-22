import { z } from 'zod';
import { partySchema } from '../../shared/schemas';
import type { CallNote } from '../../shared/types';
import { nowIso, syncSoon, type ServiceContext } from './context';
import { ServiceError } from './errors';

export const addNoteSchema = z.object({
  requirementId: z.string().min(1),
  callWith: partySchema,
  body: z.string().trim().min(1, 'Type what was said on the call'),
  notedAt: z.string().optional(),
});
export const updateNoteSchema = z.object({
  id: z.string().min(1),
  callWith: partySchema.optional(),
  body: z.string().trim().min(1, 'Type what was said on the call').optional(),
});
export type AddNoteInput = z.infer<typeof addNoteSchema>;
export type UpdateNoteInput = z.infer<typeof updateNoteSchema>;

export class CallNotesService {
  constructor(private readonly ctx: ServiceContext) {}

  /** Newest first. */
  list(requirementId: string): CallNote[] {
    this.ctx.session.requireUser();
    return this.ctx.cache
      .list('callNotes')
      .filter((n) => n.requirementId === requirementId)
      .sort((a, b) => b.notedAt.localeCompare(a.notedAt));
  }

  add(input: AddNoteInput): CallNote {
    const user = this.ctx.session.requireUser();
    const parsed = parse(addNoteSchema, input);
    const req = this.ctx.cache.get('requirements', parsed.requirementId);
    if (!req || req.deletedAt) throw new ServiceError('NOT_FOUND', 'This requirement no longer exists.');

    const now = nowIso(this.ctx);
    const note: CallNote = {
      id: this.ctx.newId(),
      version: 0,
      createdAt: now,
      updatedAt: now,
      updatedBy: user.id,
      requirementId: parsed.requirementId,
      callWith: parsed.callWith,
      body: parsed.body,
      notedAt: parsed.notedAt ?? now,
    };
    this.ctx.cache.createLocal('callNotes', note, now);
    syncSoon(this.ctx);
    return note;
  }

  update(input: UpdateNoteInput): CallNote {
    const user = this.ctx.session.requireUser();
    const parsed = parse(updateNoteSchema, input);
    const existing = this.ctx.cache.get('callNotes', parsed.id);
    if (!existing || existing.deletedAt) throw new ServiceError('NOT_FOUND', 'This note no longer exists.');
    const now = nowIso(this.ctx);
    const next: CallNote = {
      ...existing,
      ...(parsed.body !== undefined ? { body: parsed.body } : {}),
      ...(parsed.callWith !== undefined ? { callWith: parsed.callWith } : {}),
      updatedAt: now,
      updatedBy: user.id,
    };
    this.ctx.cache.updateLocal('callNotes', next, now);
    syncSoon(this.ctx);
    return next;
  }

  remove(id: string): void {
    const user = this.ctx.session.requireUser();
    const existing = this.ctx.cache.get('callNotes', id);
    if (!existing || existing.deletedAt) throw new ServiceError('NOT_FOUND', 'This note no longer exists.');
    this.ctx.cache.softDeleteLocal('callNotes', id, user.id, nowIso(this.ctx));
    syncSoon(this.ctx);
  }
}

function parse<S extends z.ZodTypeAny>(schema: S, value: unknown): z.infer<S> {
  const r = schema.safeParse(value);
  if (!r.success)
    throw new ServiceError('VALIDATION', r.error.issues[0]?.message ?? 'Check the values and try again.');
  return r.data as z.infer<S>;
}
