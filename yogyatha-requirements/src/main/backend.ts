import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { hostname } from 'node:os';
import { join } from 'node:path';
import { ulid } from 'ulid';
import { OllamaProvider } from './ai/OllamaProvider';
import { Indexer } from './files/Indexer';
import { IndexStore } from './files/IndexStore';
import type { IndexProgress } from '../shared/files';
import type { ComputerInfo, SyncStatus } from '../shared/types';
import { plainImageTools, type ImageTools } from './photos/ImageTools';
import { AttachmentStore } from './attachments/AttachmentStore';
import { PhotoStore } from './photos/PhotoStore';
import { createServices, type Services } from './services';
import { fileSyncHooks } from './services/syncHooks';
import type { ServiceContext } from './services/context';
import { SessionService } from './services/SessionService';
import { LocalCache } from './storage/LocalCache';
import { localDay } from './services/RequirementsService';
import { backupDaily } from './storage/backups';
import { MemoryAdapter } from './storage/MemoryAdapter';
import type { StorageAdapter } from './storage/StorageAdapter';
import { SyncEngine } from './storage/SyncEngine';

export interface Backend {
  services: Services;
  session: SessionService;
  engine: SyncEngine;
  ctx: ServiceContext;
  /** Waits for a sync in progress, saves, then closes the local database. */
  close(): Promise<void>;
}

/** The person is not on the Users list, or this is the first sign-in and the list could not be read. */
export class NoAccessError extends Error {
  readonly code = 'NO_ACCESS';
  constructor(
    message: string,
    readonly offline: boolean,
  ) {
    super(message);
    this.name = 'NoAccessError';
  }
}

export interface SharedStorageMode {
  adapter: StorageAdapter;
  /** The signed-in provider account. The Users table decides the role. */
  email: string;
  /** Name of the local database file. A separate cache is kept for every shared store. */
  dbName: string;
  appVersion: string;
}

/** Kept as an alias for existing tests and callers while storage providers are generalized. */
export type GoogleMode = SharedStorageMode;

interface Options {
  dataDir: string;
  onSyncStatus: (status: SyncStatus) => void;
  /** Demo mode starts as this sample user. */
  demoUserId?: string;
  /** Use an existing shared store instead of sample data. */
  shared?: SharedStorageMode;
  /** Backward-compatible alias for callers that still name this mode after its first provider. */
  google?: GoogleMode;
  /** Makes photo thumbnails. The app passes the Electron one. Tests can leave it out. */
  images?: ImageTools;
  /** Called while files are being read, so the window can show progress. */
  onIndexProgress?: (progress: IndexProgress) => void;
  /** Tests turn the folder watcher off. */
  watchFolders?: boolean;
}

/**
 * The file reader for this computer. Its search index is its own file next to the local database. Rows it finds in
 * spreadsheets become this PC's property list (docs/06 phase 8), once folders have been chosen.
 */
async function openIndexing(
  dataDir: string,
  fileName: string,
  cache: LocalCache,
  computerId: string,
  options: Options,
): Promise<{ indexer: Indexer; store: IndexStore }> {
  const store = IndexStore.open(join(dataDir, fileName));
  const indexer = new Indexer({
    store,
    computerName: computerId,
    watch: options.watchFolders ?? true,
    onProgress: options.onIndexProgress,
    onProperties: (rows) => cache.replaceProperties(rows, new Date().toISOString()),
  });
  indexer.start();
  return { indexer, store };
}

/**
 * Builds the local cache, the shared-database adapter, the sync engine and the services.
 * In demo mode (no shared store chosen yet): the "shared database" is an in-memory
 * adapter that is saved to a file next to the local cache, so restarts behave like a real shared store.
 */
export async function createBackend(options: Options): Promise<Backend> {
  const sharedMode = options.shared ?? options.google;
  if (sharedMode) return createSharedBackend(options, sharedMode);
  const { dataDir, onSyncStatus, demoUserId = 'u-priya' } = options;
  if (!__DEMO_MODE__) {
    throw new Error('Sign in and choose the shared database first.');
  }

  const cache = LocalCache.open(join(dataDir, 'yogyatha.db'));
  // One copy a day, the last seven kept. It runs in the background and never holds up the start.
  const backup = backupDaily(cache, dataDir, localDay(new Date()));
  const adapter = new MemoryAdapter();
  // The twelve sample properties, so demo mode has something to match. A release build has no sample data.
  if (cache.propertyCount() === 0) {
    const { buildSampleProperties } = await import('../shared/sampleData');
    cache.replaceProperties(buildSampleProperties(new Date()), new Date().toISOString());
  }

  const demoFile = join(dataDir, 'demo-shared-database.json');
  if (existsSync(demoFile)) {
    adapter.restoreSnapshot(
      JSON.parse(readFileSync(demoFile, 'utf8')) as Parameters<MemoryAdapter['restoreSnapshot']>[0],
    );
  } else {
    const { seedDemo } = await import('./services/seed');
    await seedDemo(adapter);
    save();
  }

  let timer: ReturnType<typeof setTimeout> | null = null;
  function save(): void {
    const tmp = `${demoFile}.tmp`;
    writeFileSync(tmp, JSON.stringify(adapter.snapshot()));
    renameSync(tmp, demoFile);
  }
  adapter.onChange = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(save, 200);
  };

  const photoStore = new PhotoStore(join(dataDir, 'photos'));
  const attachments = new AttachmentStore(join(dataDir, 'files'));
  const syncHooks = fileSyncHooks({ cache, adapter, photos: photoStore, attachments });
  const engine = new SyncEngine(cache, adapter, {
    onStatus: onSyncStatus,
    ...syncHooks.engine,
  });
  await engine.syncNow();
  engine.start();

  const indexing = await openIndexing(dataDir, 'index.db', cache, computerName(), options);
  const session = new SessionService(cache, demoUserId, true);
  const ctx: ServiceContext = {
    cache,
    engine,
    adapter,
    session,
    clock: () => new Date(),
    newId: () => ulid(),
    computerId: computerName(),
    indexer: indexing.indexer,
    indexStore: indexing.store,
    // The address can be changed for tests. The provider refuses any that is not this computer.
    ai: new OllamaProvider(process.env['YOGYATHA_AI_URL']),
    photos: {
      store: photoStore,
      images: options.images ?? plainImageTools,
      failures: syncHooks.failures,
    },
    attachments,
  };

  const services = createServices(ctx);
  return {
    services,
    session,
    engine,
    ctx,
    async close() {
      services.ask.close();
      await indexing.indexer.close();
      indexing.store.close();
      await engine.shutdown();
      await backup; // never close the database under a copy that is still being written
      if (timer) {
        clearTimeout(timer);
        save();
      }
      cache.close();
    },
  };
}

/** The name of this computer. Tests may set their own, so two copies on one PC look like two computers. */
export const computerName = (): string => process.env['YOGYATHA_COMPUTER_NAME'] || hostname();

const userForEmail = (cache: LocalCache, email: string) =>
  cache.list('users').find((u) => u.active && !u.deletedAt && u.email.toLowerCase() === email.toLowerCase());

/**
 * The local cache fills from the selected shared store and every edit is sent back to it.
 * The role comes from the Users tab by email (docs/07 decision 2). A person who is not on it gets no access.
 */
async function createSharedBackend(
  options: Options,
  { adapter, email, dbName, appVersion }: SharedStorageMode,
): Promise<Backend> {
  const { dataDir, onSyncStatus, images } = options;
  const cache = LocalCache.open(join(dataDir, dbName));
  const backup = backupDaily(cache, dataDir, localDay(new Date()));
  const computerId = computerName();
  const indexing = await openIndexing(dataDir, `index-${dbName}`, cache, computerId, options);

  const info = (): ComputerInfo => ({
    id: computerId,
    name: computerId,
    userEmail: email,
    lastSeen: new Date().toISOString(),
    appVersion,
    ...indexing.indexer.summary(),
  });
  // Each shared Sheet keeps its own photo folder on this PC, next to its own local database.
  const photoStore = new PhotoStore(join(dataDir, `photos-${dbName.replace(/\.db$/, '')}`));
  const attachments = new AttachmentStore(join(dataDir, `files-${dbName.replace(/\.db$/, '')}`));
  const syncHooks = fileSyncHooks({ cache, adapter, photos: photoStore, attachments });
  const engine = new SyncEngine(cache, adapter, {
    ...syncHooks.engine,
    onStatus: (status) => {
      onSyncStatus(status);
      // Tell the shared database this computer is alive. A failure here must never disturb the person.
      if (status.kind === 'upToDate') void adapter.heartbeat(info()).catch(() => undefined);
    },
  });
  await adapter.connect().catch(() => undefined); // offline is fine: the local copy is used
  await engine.syncNow();

  const user = userForEmail(cache, email);
  if (!user) {
    await indexing.indexer.close();
    indexing.store.close();
    await engine.shutdown();
    await backup;
    cache.close();
    const offline = engine.status().kind === 'offline';
    throw new NoAccessError(
      offline
        ? 'Connect to the internet once to finish signing in.'
        : `${email} is not on the Users list. Ask an admin to add you.`,
      offline,
    );
  }
  engine.start();

  const session = new SessionService(cache, user.id, false);
  const ctx: ServiceContext = {
    cache,
    engine,
    adapter,
    session,
    clock: () => new Date(),
    newId: () => ulid(),
    computerId,
    indexer: indexing.indexer,
    indexStore: indexing.store,
    // The address can be changed for tests. The provider refuses any that is not this computer.
    ai: new OllamaProvider(process.env['YOGYATHA_AI_URL']),
    photos: { store: photoStore, images: images ?? plainImageTools, failures: syncHooks.failures },
    attachments,
  };
  const services = createServices(ctx);
  return {
    services,
    session,
    engine,
    ctx,
    async close() {
      services.ask.close();
      await indexing.indexer.close();
      indexing.store.close();
      await engine.shutdown();
      await backup;
      cache.close();
    },
  };
}
