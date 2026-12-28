import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { z } from 'zod';
import {
  attachmentTypeOf,
  filesIn,
  maxAttachmentBytes,
  type AttachmentType,
  type FileValue,
} from '../../shared/attachments';
import type { Requirement } from '../../shared/types';
import type { AttachmentStore } from '../attachments/AttachmentStore';
import type { LocalCache, OutboxEntry } from '../storage/LocalCache';
import { OfflineError, provisionalNumberPrefix, type StorageAdapter } from '../storage/StorageAdapter';
import type { ServiceContext } from './context';
import { ServiceError } from './errors';
import type { IncomingFile } from './PhotosService';

export const openAttachmentSchema = z.object({
  fileId: z.string().regex(/^[A-Za-z0-9-]{4,64}$/, 'This file could not be opened.'),
  requirementId: z.string().min(1).optional(),
});

const mimeOf: Record<AttachmentType, string> = {
  PDF: 'application/pdf',
  DOCX: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  XLSX: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  PPTX: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};

/** Where a file is in the shared folder, remembered on this PC so the same file is never sent twice. */
const sentKey = (id: string): string => `file:${id}`;

/** A file no record or draft uses is only removed once it has been untouched this long. */
const sweepAfterMs = 2 * 24 * 60 * 60 * 1000;

const dataOf = (payload: Record<string, unknown>) => payload['data'] as Record<string, unknown> | undefined;
const unsent = (data: Record<string, unknown> | undefined): FileValue[] =>
  filesIn(data)
    .map(([, file]) => file)
    .filter((file) => file.id && !file.driveFileId);

/** The same data with the shared id filled in wherever this file is used. */
function withDriveId(
  data: Record<string, unknown> | undefined,
  id: string,
  driveFileId: string,
): Record<string, unknown> {
  const next = { ...data };
  for (const [key, file] of filesIn(data)) if (file.id === id) next[key] = { ...file, driveFileId };
  return next;
}

/**
 * What the sync engine needs for File fields: the file goes to the shared folder before the record that names it is
 * sent, so a record in the shared database never points at a file nobody else can open.
 */
export function attachmentSyncHooks(input: {
  cache: LocalCache;
  adapter: StorageAdapter;
  store: AttachmentStore;
}) {
  const { cache, adapter, store } = input;

  const needsPrepare = (entry: OutboxEntry): boolean =>
    entry.table === 'requirements' &&
    (entry.op === 'create' || entry.op === 'update') &&
    unsent(dataOf(entry.payload)).length > 0;

  async function prepare(entry: OutboxEntry): Promise<OutboxEntry> {
    const record = entry.payload as unknown as Requirement;
    for (const file of unsent(dataOf(entry.payload))) {
      const id = file.id as string;
      let driveFileId = cache.getMeta(sentKey(id));
      if (!driveFileId) {
        const path = store.path(id);
        if (!path) {
          throw new Error(
            `${file.name} is no longer on this PC. Open ${record.name} and add the file again.`,
          );
        }
        const folder = record.number.startsWith(provisionalNumberPrefix) ? record.id : record.number;
        const sent = await adapter.putFile(
          `Files/${folder}/${basename(path)}`,
          readFileSync(path),
          mimeOf[file.type as AttachmentType],
        );
        driveFileId = sent.fileId;
        cache.setMeta(sentKey(id), driveFileId);
      }
      // Read both again: the person may have saved another edit while the file was on its way.
      const queued = cache.outboxEntry(entry.seq);
      if (queued) {
        const data = withDriveId(dataOf(queued.payload), id, driveFileId);
        cache.replaceOutbox(queued.seq, queued.op, { ...queued.payload, data });
      }
      const local = cache.get('requirements', record.id);
      if (local) {
        cache.writeLocalCopy('requirements', {
          ...local,
          data: withDriveId(local.data, id, driveFileId),
        } as Requirement);
      }
    }
    return cache.outboxEntry(entry.seq) ?? entry;
  }

  return { needsPrepare, prepare };
}

/**
 * The file in a File field (the Brochure on the Builder form). A chosen file is copied to this PC at once and becomes
 * part of the form, so Save keeps it with the draft and Save changes shares it. The sync engine uploads it.
 */
export class AttachmentsService {
  constructor(
    private readonly ctx: ServiceContext,
    private readonly store: AttachmentStore,
  ) {}

  /** Checks a chosen file and keeps a copy. Nothing is written for a file that is refused. */
  keep(file: IncomingFile): FileValue {
    this.ctx.session.requireUser();
    const refuse = (why: string): never => {
      throw new ServiceError('VALIDATION', why);
    };
    if ('error' in file) return refuse(file.error);
    if (file.data.length === 0) return refuse('This file is empty.');
    if (file.data.length > maxAttachmentBytes) return refuse('This file is larger than 25 MB.');
    const type = attachmentTypeOf(file.name, file.data);
    if (!type) return refuse('Only PDF, Word, Excel and PowerPoint files can be added.');
    const id = this.ctx.newId();
    this.store.put(id, file.name, type, Buffer.from(file.data));
    return { id, name: file.name.slice(0, 200), type };
  }

  /**
   * The path of a file, for the main process to open. It comes from this PC when it is here, and otherwise from the
   * shared folder. Only a file that the record (or its draft) names can be fetched.
   */
  async pathToOpen(input: unknown): Promise<string> {
    this.ctx.session.requireUser();
    const { fileId, requirementId } = openAttachmentSchema.parse(input);
    const here = this.store.path(fileId);
    if (here) return here;
    const file = requirementId ? this.find(requirementId, fileId) : undefined;
    if (!file?.driveFileId) throw new ServiceError('NOT_FOUND', 'This file is no longer here.');
    let data: Buffer;
    try {
      data = await this.ctx.adapter.getFile(file.driveFileId);
    } catch (err) {
      if (err instanceof OfflineError)
        throw new ServiceError(
          'OFFLINE',
          'This file is not on this PC yet. Connect to the internet to see it.',
        );
      throw new ServiceError('NOT_FOUND', 'This file could not be opened.');
    }
    // What came back must be what the record says it is before Windows is asked to open it.
    if (attachmentTypeOf(`x.${file.type}`, data) !== file.type)
      throw new ServiceError('NOT_FOUND', 'This file could not be opened.');
    return this.store.put(fileId, file.name, file.type, data);
  }

  private find(requirementId: string, fileId: string): FileValue | undefined {
    const record = this.ctx.cache.get('requirements', requirementId);
    const draft = this.ctx.cache.getDraft('requirements', requirementId)?.body;
    return [...filesIn(record?.data), ...filesIn(draft ? dataOf(draft) : undefined)]
      .map(([, file]) => file)
      .find((file) => file.id === fileId && file.driveFileId);
  }

  /** Removes copies that no record and no draft uses. Anything touched in the last two days is left alone. */
  sweep(): void {
    const cutoff = Date.now() - sweepAfterMs; // file times are real times
    const old = this.store.entries().filter((e) => e.modifiedMs <= cutoff);
    if (old.length === 0) return;
    const wanted = new Set<string | undefined>();
    const add = (data: Record<string, unknown> | undefined) => {
      for (const [, file] of filesIn(data)) wanted.add(file.id);
    };
    for (const r of this.ctx.cache.list('requirements', { includeDeleted: true })) add(r.data);
    for (const d of this.ctx.cache.listDrafts('requirements')) add(dataOf(d.body));
    for (const { id } of old) if (!wanted.has(id)) this.store.remove(id);
  }
}
