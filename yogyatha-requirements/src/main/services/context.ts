import type { AiProvider } from '../ai/AiProvider';
import type { ImageTools } from '../photos/ImageTools';
import type { AttachmentStore } from '../attachments/AttachmentStore';
import type { PhotoStore } from '../photos/PhotoStore';
import type { Indexer } from '../files/Indexer';
import type { IndexStore } from '../files/IndexStore';
import type { LocalCache } from '../storage/LocalCache';
import type { StorageAdapter } from '../storage/StorageAdapter';
import type { SyncEngine } from '../storage/SyncEngine';
import type { SessionService } from './SessionService';

/** What every service needs. Built once at start-up (main/backend.ts) and in tests. */
export interface ServiceContext {
  cache: LocalCache;
  engine: SyncEngine;
  adapter: StorageAdapter;
  session: SessionService;
  clock: () => Date;
  newId: () => string;
  computerId: string;
  /** Reads the chosen folders on this PC and keeps the search index. Tests may leave it out. */
  indexer?: Indexer;
  indexStore?: IndexStore;
  /** The AI behind Ask AI. Without it, Ask AI shows keyword results. */
  ai?: AiProvider;
  /** Where photo files live on this PC, how thumbnails are made, and which uploads failed. Tests may leave it out. */
  photos?: { store: PhotoStore; images: ImageTools; failures: Map<string, string> };
  /** Where the files of File fields (the Brochure) are kept on this PC. Tests may leave it out. */
  attachments?: AttachmentStore;
}

export const nowIso = (ctx: ServiceContext): string => ctx.clock().toISOString();

/** Starts a sync without waiting for it. The edit is already safe in the local cache and the outbox. */
export function syncSoon(ctx: ServiceContext): void {
  void ctx.engine.syncNow();
}
