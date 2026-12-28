import type { AttachmentStore } from '../attachments/AttachmentStore';
import type { PhotoStore } from '../photos/PhotoStore';
import type { LocalCache, OutboxEntry } from '../storage/LocalCache';
import type { StorageAdapter } from '../storage/StorageAdapter';
import { attachmentSyncHooks } from './AttachmentsService';
import { photoSyncHooks } from './PhotosService';

/** Everything that has to reach the shared folder before a row is sent: pictures and the files of File fields. */
export function fileSyncHooks(input: {
  cache: LocalCache;
  adapter: StorageAdapter;
  photos: PhotoStore;
  attachments: AttachmentStore;
}) {
  const { cache, adapter } = input;
  const photos = photoSyncHooks({ cache, adapter, store: input.photos });
  const files = attachmentSyncHooks({ cache, adapter, store: input.attachments });
  const isPhoto = (e: OutboxEntry): boolean => e.table === 'photos' && e.op === 'create';
  return {
    engine: {
      needsPrepare: (e: OutboxEntry): boolean => isPhoto(e) || files.needsPrepare(e),
      prepare: (e: OutboxEntry): Promise<OutboxEntry> => (isPhoto(e) ? photos.prepare(e) : files.prepare(e)),
      afterDelete: photos.afterDelete,
    },
    failures: photos.failures,
  };
}
