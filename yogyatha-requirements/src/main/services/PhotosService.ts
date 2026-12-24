import { z } from 'zod';
import {
  captionFromName,
  maxPhotoBytes,
  maxPhotosPerRecord,
  sniffImage,
  type AddPhotosResult,
  type PhotoImageKind,
  type PhotoSkip,
  type PhotoView,
} from '../../shared/photos';
import { requirementDraftSchema } from '../../shared/schemas';
import type { PhotoRef } from '../../shared/types';
import type { ImageTools } from '../photos/ImageTools';
import type { PhotoStore } from '../photos/PhotoStore';
import { OfflineError, provisionalNumberPrefix, type StorageAdapter } from '../storage/StorageAdapter';
import type { LocalCache, OutboxEntry } from '../storage/LocalCache';
import { nowIso, syncSoon, type ServiceContext } from './context';
import { ServiceError } from './errors';

/** One file the person chose. Either its bytes, or the reason it could not be read. */
export type IncomingFile = { name: string; data: Uint8Array } | { name: string; error: string };

export const captionSchema = z.string().trim().max(60, 'Keep the caption to 60 characters');
export const updatePhotoSchema = z.object({ id: z.string().min(1), caption: captionSchema });
export const reorderPhotosSchema = z.object({
  requirementId: z.string().min(1),
  order: z.array(z.string().min(1)).max(maxPhotosPerRecord),
});
export const attachStagedSchema = z.object({
  requirementId: z.string().min(1),
  photos: z.array(z.object({ id: z.string().min(1), caption: captionSchema })).max(maxPhotosPerRecord),
});
export type AttachStagedInput = z.infer<typeof attachStagedSchema>;

/** A staged photo that could not be attached, with the reason. */
export interface AttachResult {
  attached: number;
  failed: PhotoSkip[];
}

/** A picture nobody wants is only removed once it has been untouched this long. */
const sweepAfterMs = 2 * 24 * 60 * 60 * 1000;

interface SyncHooksInput {
  cache: LocalCache;
  adapter: StorageAdapter;
  store: PhotoStore;
}

/**
 * What the sync engine needs for photos (docs/04 section 4): a new photo uploads its picture and thumbnail before its
 * row is sent, and a deleted photo's files are removed from the shared folder. Pictures are never put in the Sheet.
 */
export function photoSyncHooks({ cache, adapter, store }: SyncHooksInput) {
  /** Photos whose upload was refused for a reason other than being offline. The photo list shows them with Retry. */
  const failures = new Map<string, string>();

  async function prepare(entry: OutboxEntry): Promise<OutboxEntry> {
    const first = entry.payload as unknown as PhotoRef;
    // Nothing to upload: it was removed before it was sent, or the picture is already in the shared folder.
    if (first.deletedAt) return entry;
    const id = first.id;
    try {
      let current = entry;
      const save = (patch: Partial<PhotoRef>): void => {
        const next = { ...current.payload, ...patch };
        cache.replaceOutbox(current.seq, 'create', next);
        cache.writeLocalCopy('photos', next as unknown as PhotoRef);
        current = cache.outboxEntry(current.seq) ?? current;
      };
      const folder = (() => {
        const req = cache.get('requirements', first.requirementId);
        return req && !req.number.startsWith(provisionalNumberPrefix) ? req.number : first.requirementId;
      })();

      if (!first.driveFileId) {
        const full = store.read(id, 'full');
        if (!full) throw new Error('The picture is no longer on this PC.');
        const mime = sniffImage(full) ?? 'image/jpeg';
        const { fileId } = await adapter.putFile(
          `Photos/${folder}/${id}.${mime === 'image/png' ? 'png' : 'jpg'}`,
          full,
          mime,
        );
        save({ driveFileId: fileId });
      }
      const thumb = store.read(id, 'thumb');
      if (thumb && !(current.payload as unknown as PhotoRef).thumbDriveFileId) {
        const { fileId } = await adapter.putFile(`Photos/${folder}/${id}-thumb.jpg`, thumb, 'image/jpeg');
        save({ thumbDriveFileId: fileId });
      }
      failures.delete(id);
      return current;
    } catch (err) {
      if (!(err instanceof OfflineError))
        failures.set(id, 'The shared folder did not accept this picture. It will be tried again.');
      throw err;
    }
  }

  async function afterDelete(table: string, recordId: string): Promise<void> {
    if (table !== 'photos') return;
    const row = cache.get('photos', recordId);
    if (!row) return;
    try {
      if (row.driveFileId) await adapter.deleteFile(row.driveFileId);
      if (row.thumbDriveFileId) await adapter.deleteFile(row.thumbDriveFileId);
    } catch {
      // A file left behind in the shared folder is harmless. The delete itself already succeeded.
    }
  }

  return { prepare, afterDelete, failures, prepareTables: ['photos'] as const };
}
export type PhotoSyncHooks = ReturnType<typeof photoSyncHooks>;

/**
 * Photos on a requirement (docs/01 Photos). The record and its queue entry are written locally at once, the files
 * go in the local store, and the sync engine uploads them. A photo added to a requirement that is not shared yet is
 * "staged": its files wait on this PC, listed in the draft, and become real photos when the record is first saved.
 */
export class PhotosService {
  constructor(
    private readonly ctx: ServiceContext,
    private readonly store: PhotoStore,
    private readonly images: ImageTools,
    private readonly failures: Map<string, string> = new Map(),
  ) {}

  // ---- reading ----

  /** In the order the person set. */
  list(requirementId: string): PhotoView[] {
    this.ctx.session.requireUser();
    return this.liveRows(requirementId).map((p) => this.view(p));
  }

  private liveRows(requirementId: string): PhotoRef[] {
    return this.ctx.cache
      .list('photos')
      .filter((p) => p.requirementId === requirementId)
      .sort((a, b) => a.position - b.position || a.createdAt.localeCompare(b.createdAt));
  }

  private view(p: PhotoRef): PhotoView {
    let status: PhotoView['status'] = 'ready';
    const failure = this.failures.get(p.id);
    if (!p.driveFileId) status = failure ? 'failed' : 'waiting';
    return {
      id: p.id,
      caption: p.caption,
      position: p.position,
      status,
      ...(failure && status === 'failed' ? { error: failure } : {}),
    };
  }

  /**
   * The picture as a data URL. It comes from this PC when it is here, and otherwise from the shared folder (and is
   * kept here for next time). Offline and not on this PC: a message the person can act on.
   */
  async image(id: string, kind: PhotoImageKind): Promise<{ dataUrl: string }> {
    this.ctx.session.requireUser();
    const local =
      this.store.read(id, kind === 'thumb' ? 'thumb' : 'full') ??
      (kind === 'thumb' ? this.store.read(id, 'full') : null);
    if (local) return { dataUrl: toDataUrl(local) };

    const row = this.ctx.cache.get('photos', id);
    const fileId = kind === 'thumb' ? (row?.thumbDriveFileId ?? row?.driveFileId) : row?.driveFileId;
    if (!row || !fileId) throw new ServiceError('NOT_FOUND', 'This photo is no longer here.');
    try {
      const data = await this.ctx.adapter.getFile(fileId);
      const asThumb = kind === 'thumb' && !!row.thumbDriveFileId;
      this.store.put(id, asThumb ? 'thumb' : 'full', data);
      return { dataUrl: toDataUrl(data) };
    } catch (err) {
      if (err instanceof OfflineError)
        throw new ServiceError(
          'OFFLINE',
          'This photo is not on this PC yet. Connect to the internet to see it.',
        );
      throw new ServiceError('NOT_FOUND', 'This photo could not be opened.');
    }
  }

  // ---- adding ----

  /** Adds pictures to a requirement that exists. */
  add(requirementId: string, files: readonly IncomingFile[]): AddPhotosResult {
    const user = this.ctx.session.requireUser();
    this.requireRecord(requirementId);
    const room = maxPhotosPerRecord - this.liveRows(requirementId).length;
    const { ready, skipped } = this.accept(files, room);
    const now = nowIso(this.ctx);
    let position = this.nextPosition(requirementId);
    const added: PhotoView[] = [];
    for (const item of ready) {
      const row: PhotoRef = {
        id: item.id,
        version: 0,
        createdAt: now,
        updatedAt: now,
        updatedBy: user.id,
        requirementId,
        caption: captionFromName(item.name),
        driveFileId: '',
        position: position++,
      };
      this.ctx.cache.createLocal('photos', row, now);
      added.push(this.view(row));
    }
    if (added.length > 0) syncSoon(this.ctx);
    return { added, skipped };
  }

  /** Keeps pictures on this PC for a requirement that is not shared yet. `room` is how many more the form can take. */
  stage(files: readonly IncomingFile[], room: number): AddPhotosResult {
    this.ctx.session.requireUser();
    const { ready, skipped } = this.accept(files, room);
    return {
      added: ready.map((item, i) => ({
        id: item.id,
        caption: captionFromName(item.name),
        position: i,
        status: 'ready' as const,
        staged: true,
      })),
      skipped,
    };
  }

  /** Throws away pictures that were staged and are not wanted. Only ids that are not photos yet are touched. */
  discardStaged(ids: readonly string[]): void {
    this.ctx.session.requireUser();
    for (const id of ids) if (!this.ctx.cache.get('photos', id)) this.store.remove(id);
  }

  /** Turns the staged pictures of a draft into photos, once the record has been saved and shared. */
  attachStaged(input: unknown): AttachResult {
    const user = this.ctx.session.requireUser();
    const parsed = attachStagedSchema.parse(input);
    this.requireRecord(parsed.requirementId);
    const now = nowIso(this.ctx);
    let position = this.nextPosition(parsed.requirementId);
    let room = maxPhotosPerRecord - this.liveRows(parsed.requirementId).length;
    const failed: PhotoSkip[] = [];
    let attached = 0;
    for (const p of parsed.photos) {
      if (this.ctx.cache.get('photos', p.id)) {
        attached += 1; // attached by an earlier try
        continue;
      }
      if (room <= 0) {
        failed.push({
          name: p.caption || 'Photo',
          reason: `A record can have up to ${maxPhotosPerRecord} photos.`,
        });
        this.store.remove(p.id);
        continue;
      }
      if (!this.store.has(p.id)) {
        failed.push({ name: p.caption || 'Photo', reason: 'The picture is no longer on this PC.' });
        continue;
      }
      this.ctx.cache.createLocal(
        'photos',
        {
          id: p.id,
          version: 0,
          createdAt: now,
          updatedAt: now,
          updatedBy: user.id,
          requirementId: parsed.requirementId,
          caption: p.caption,
          driveFileId: '',
          position: position++,
        },
        now,
      );
      room -= 1;
      attached += 1;
    }
    if (attached > 0) syncSoon(this.ctx);
    return { attached, failed };
  }

  // ---- changing ----

  update(input: unknown): PhotoView {
    const user = this.ctx.session.requireUser();
    const { id, caption } = updatePhotoSchema.parse(input);
    const row = this.requirePhoto(id);
    const next: PhotoRef = { ...row, caption, updatedAt: nowIso(this.ctx), updatedBy: user.id };
    this.ctx.cache.updateLocal('photos', next, next.updatedAt);
    syncSoon(this.ctx);
    return this.view(next);
  }

  remove(id: string): void {
    const user = this.ctx.session.requireUser();
    this.requirePhoto(id);
    this.ctx.cache.softDeleteLocal('photos', id, user.id, nowIso(this.ctx));
    // The picture is not needed on this PC any more. Its copy in the shared folder goes when the delete is sent.
    this.store.remove(id);
    syncSoon(this.ctx);
  }

  /**
   * Puts a new picture in the place of an old one, keeping its caption and position. The old photo is deleted,
   * so every other computer sees one change, not an edit that is half done.
   */
  replace(id: string, file: IncomingFile): { photo: PhotoView; skipped: PhotoSkip[] } {
    const user = this.ctx.session.requireUser();
    const old = this.requirePhoto(id);
    const { ready, skipped } = this.accept([file], 1);
    const item = ready[0];
    if (!item) return { photo: this.view(old), skipped };
    const now = nowIso(this.ctx);
    const row: PhotoRef = {
      id: item.id,
      version: 0,
      createdAt: now,
      updatedAt: now,
      updatedBy: user.id,
      requirementId: old.requirementId,
      caption: old.caption,
      driveFileId: '',
      position: old.position,
    };
    this.ctx.cache.createLocal('photos', row, now);
    this.ctx.cache.softDeleteLocal('photos', old.id, user.id, now);
    this.store.remove(old.id);
    syncSoon(this.ctx);
    return { photo: this.view(row), skipped };
  }

  /** `order` lists the photo ids in the new order. Photos missing from it keep their place after the others. */
  reorder(input: unknown): PhotoView[] {
    const user = this.ctx.session.requireUser();
    const { requirementId, order } = reorderPhotosSchema.parse(input);
    const rows = this.liveRows(requirementId);
    const known = new Set(rows.map((r) => r.id));
    const wanted = order.filter((id) => known.has(id));
    const rest = rows.filter((r) => !wanted.includes(r.id)).map((r) => r.id);
    const now = nowIso(this.ctx);
    [...wanted, ...rest].forEach((id, position) => {
      const row = rows.find((r) => r.id === id);
      if (!row || row.position === position) return;
      this.ctx.cache.updateLocal('photos', { ...row, position, updatedAt: now, updatedBy: user.id }, now);
    });
    syncSoon(this.ctx);
    return this.list(requirementId);
  }

  /** Tries the waiting uploads again now. */
  retry(): void {
    this.ctx.session.requireUser();
    this.failures.clear();
    syncSoon(this.ctx);
  }

  /**
   * Removes pictures nobody wants: ones whose photo is gone, and staged ones from a draft that was never kept.
   * Anything touched in the last two days is left alone.
   */
  sweep(): void {
    const wanted = new Set<string>();
    for (const draft of this.ctx.cache.listDrafts('requirements')) {
      const parsed = requirementDraftSchema.safeParse(draft.body);
      if (parsed.success) for (const p of parsed.data.pendingPhotos ?? []) wanted.add(p.id);
    }
    // File times are real times, so the real clock is the one to compare with.
    const cutoff = Date.now() - sweepAfterMs;
    for (const { id, modifiedMs } of this.store.entries()) {
      const row = this.ctx.cache.get('photos', id);
      if (row && !row.deletedAt) continue;
      if (wanted.has(id) || modifiedMs > cutoff) continue;
      this.store.remove(id);
    }
  }

  // ---- helpers ----

  private requireRecord(requirementId: string): void {
    const req = this.ctx.cache.get('requirements', requirementId);
    if (!req || req.deletedAt) throw new ServiceError('NOT_FOUND', 'This requirement no longer exists.');
  }

  private requirePhoto(id: string): PhotoRef {
    const row = this.ctx.cache.get('photos', id);
    if (!row || row.deletedAt) throw new ServiceError('NOT_FOUND', 'This photo no longer exists.');
    return row;
  }

  private nextPosition(requirementId: string): number {
    return this.liveRows(requirementId).reduce((max, p) => Math.max(max, p.position + 1), 0);
  }

  /** Checks each file and stores the good ones. Nothing is written for a file that is refused. */
  private accept(
    files: readonly IncomingFile[],
    room: number,
  ): { ready: { id: string; name: string }[]; skipped: PhotoSkip[] } {
    const ready: { id: string; name: string }[] = [];
    const skipped: PhotoSkip[] = [];
    for (const file of files) {
      if ('error' in file) {
        skipped.push({ name: file.name, reason: file.error });
        continue;
      }
      if (ready.length >= Math.max(0, room)) {
        skipped.push({ name: file.name, reason: `A record can have up to ${maxPhotosPerRecord} photos.` });
        continue;
      }
      if (file.data.length === 0) {
        skipped.push({ name: file.name, reason: 'This file is empty.' });
        continue;
      }
      if (file.data.length > maxPhotoBytes) {
        skipped.push({ name: file.name, reason: 'This photo is larger than 10 MB.' });
        continue;
      }
      if (!sniffImage(file.data)) {
        skipped.push({ name: file.name, reason: 'Only JPG and PNG pictures can be added.' });
        continue;
      }
      const data = Buffer.from(file.data);
      const thumb = this.images.thumbnail(data);
      if (!thumb) {
        skipped.push({ name: file.name, reason: 'This picture could not be opened.' });
        continue;
      }
      const id = this.ctx.newId();
      this.store.put(id, 'full', data);
      this.store.put(id, 'thumb', thumb);
      ready.push({ id, name: file.name });
    }
    return { ready, skipped };
  }
}

function toDataUrl(data: Buffer): string {
  const mime = sniffImage(data) ?? 'image/jpeg';
  return `data:${mime};base64,${data.toString('base64')}`;
}
