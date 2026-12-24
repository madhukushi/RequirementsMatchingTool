import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { hostname } from 'node:os';
import { join } from 'node:path';
import { ulid } from 'ulid';
import type { SyncStatus } from '../shared/types';
import { createServices, type Services } from './services';
import type { ServiceContext } from './services/context';
import { SessionService } from './services/SessionService';
import { LocalCache } from './storage/LocalCache';
import { localDay } from './services/RequirementsService';
import { backupDaily } from './storage/backups';
import { MemoryAdapter } from './storage/MemoryAdapter';
import { SyncEngine } from './storage/SyncEngine';

export interface Backend {
  services: Services;
  session: SessionService;
  engine: SyncEngine;
  ctx: ServiceContext;
  /** Waits for a sync in progress, saves, then closes the local database. */
  close(): Promise<void>;
}

interface Options {
  dataDir: string;
  onSyncStatus: (status: SyncStatus) => void;
  /** Demo mode starts as this sample user. */
  demoUserId?: string;
}

/**
 * Builds the local cache, the shared-database adapter, the sync engine and the services.
 * Until the Google Sheets adapter exists (phase 10) the app runs in demo mode: the "shared database" is an in-memory
 * adapter that is saved to a file next to the local cache, so restarts behave like a real shared store.
 */
export async function createBackend({
  dataDir,
  onSyncStatus,
  demoUserId = 'u-priya',
}: Options): Promise<Backend> {
  if (!__DEMO_MODE__) {
    throw new Error('The shared database is not set up yet. Google Sheets sign-in arrives in phase 10.');
  }

  const cache = LocalCache.open(join(dataDir, 'yogyatha.db'));
  // One copy a day, the last seven kept. It runs in the background and never holds up the start.
  const backup = backupDaily(cache, dataDir, localDay(new Date()));
  const adapter = new MemoryAdapter();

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

  const engine = new SyncEngine(cache, adapter, { onStatus: onSyncStatus });
  await engine.syncNow();
  engine.start();

  const session = new SessionService(cache, demoUserId, true);
  const ctx: ServiceContext = {
    cache,
    engine,
    adapter,
    session,
    clock: () => new Date(),
    newId: () => ulid(),
    computerId: hostname(),
  };

  return {
    services: createServices(ctx),
    session,
    engine,
    ctx,
    async close() {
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
