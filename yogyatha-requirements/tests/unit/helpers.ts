import { Indexer } from '../../src/main/files/Indexer';
import { IndexStore } from '../../src/main/files/IndexStore';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ulid } from 'ulid';
import { plainImageTools } from '../../src/main/photos/ImageTools';
import { PhotoStore } from '../../src/main/photos/PhotoStore';
import { AttachmentStore } from '../../src/main/attachments/AttachmentStore';
import { fileSyncHooks } from '../../src/main/services/syncHooks';
import type { Requirement } from '../../src/shared/types';
import { buildSampleProperties } from '../../src/shared/sampleData';
import { LocalCache } from '../../src/main/storage/LocalCache';
import { MemoryAdapter } from '../../src/main/storage/MemoryAdapter';
import { SyncEngine } from '../../src/main/storage/SyncEngine';

/** A clock that moves forward by one second each time it is read. */
export function steppingClock(start = '2026-12-22T09:00:00.000Z') {
  let t = new Date(start).getTime();
  return () => {
    t += 1000;
    return new Date(t);
  };
}

export function makeRequirement(overrides: Partial<Requirement> = {}): Requirement {
  return {
    id: ulid(),
    version: 0,
    createdAt: '2026-12-22T09:00:00.000Z',
    updatedAt: '2026-12-22T09:00:00.000Z',
    updatedBy: 'u-priya',
    number: 'YR-new-7F3A',
    party: 'buyer',
    name: 'Karthik Raman',
    locationText: 'Velachery, Chennai',
    contact: '9840000112',
    stage: 'new',
    waitingOn: 'team',
    handledBy: 'u-priya',
    data: {},
    formVersion: 1,
    ...overrides,
  };
}

export function makeRig() {
  const clock = steppingClock();
  const adapter = new MemoryAdapter(clock);
  const cache = LocalCache.open(':memory:');
  const statuses: string[] = [];
  const engine = new SyncEngine(cache, adapter, { now: clock, onStatus: (s) => statuses.push(s.kind) });
  return { adapter, cache, engine, clock, statuses };
}

import { createServices } from '../../src/main/services';
import { SessionService } from '../../src/main/services/SessionService';
import type { ServiceContext } from '../../src/main/services/context';
import { seedDemo } from '../../src/main/services/seed';

/** Everything wired together on sample data, with a clock the test can move forward. */
export async function makeBackendRig(startUser = 'u-priya') {
  let t = new Date('2026-12-22T09:00:00.000Z').getTime();
  const clock = () => {
    t += 1000;
    return new Date(t);
  };
  const adapter = new MemoryAdapter(clock);
  await seedDemo(adapter);
  const cache = LocalCache.open(':memory:');
  const photoStore = new PhotoStore(mkdtempSync(join(tmpdir(), 'yogyatha-photos-test-')));
  const attachments = new AttachmentStore(mkdtempSync(join(tmpdir(), 'yogyatha-files-test-')));
  const shared = fileSyncHooks({ cache, adapter, photos: photoStore, attachments });
  const engine = new SyncEngine(cache, adapter, {
    now: clock,
    ...shared.engine,
  });
  await engine.syncNow();
  const session = new SessionService(cache, startUser, true);
  let counter = 0;
  const ctx: ServiceContext = {
    cache,
    engine,
    adapter,
    session,
    clock,
    newId: () => ulid(t + ++counter),
    computerId: 'test-pc',
    photos: { store: photoStore, images: plainImageTools, failures: shared.failures },
    attachments,
  };
  // An in-memory search index. The folder watcher is off, so a test reads folders only when it asks.
  const indexStore = IndexStore.open(':memory:');
  const indexer = new Indexer({
    store: indexStore,
    computerName: 'test-pc',
    watch: false,
    onProperties: (rows) => cache.replaceProperties(rows, clock().toISOString()),
  });
  indexer.start();
  ctx.indexer = indexer;
  ctx.indexStore = indexStore;
  const services = createServices(ctx);
  return {
    ...services,
    indexer,
    ctx,
    photoStore,
    attachmentStore: attachments,
    cache,
    engine,
    adapter,
    session,
    advanceDays: (days: number) => {
      t += days * 24 * 60 * 60 * 1000;
    },
    /** Lets fire-and-forget syncs finish. */
    settle: () => engine.syncNow(),
  };
}

export const newBuyerValues = (overrides: Record<string, unknown> = {}) => ({
  party: 'buyer' as const,
  name: 'Rajesh Kumar',
  locationText: 'Velachery',
  contact: '98400 00999',
  stage: 'new',
  handledBy: 'u-priya',
  data: { propertyType: 'apartment', size: '3bhk', budget: { min: 9_000_000, max: 11_000_000 } },
  ...overrides,
});

const areas = ['Velachery', 'Adyar', 'Sholinganallur', 'Perungudi', 'Tambaram', 'Medavakkam', 'Pallikaranai'];
const stages = ['new', 'called', 'siteVisit', 'negotiation', 'closed'];
const parties = ['buyer', 'seller', 'builder'] as const;

/** Adds `count` records straight into the local copy, the way a large first sync would. */
export function addManyRecords(rig: Awaited<ReturnType<typeof makeBackendRig>>, count: number) {
  for (let i = 0; i < count; i += 1) {
    const n = 1000 + i;
    const row: Requirement = {
      id: `01J1${String(n).padStart(22, '0')}`,
      version: 1,
      createdAt: new Date(Date.UTC(2026, 0, 1) + i * 60_000).toISOString(),
      updatedAt: new Date(Date.UTC(2026, 0, 1) + i * 60_000).toISOString(),
      updatedBy: 'u-priya',
      number: `YR-${String(n).padStart(4, '0')}`,
      party: parties[i % 3] as Requirement['party'],
      name: `Person ${i} Kumar`,
      locationText: areas[i % areas.length] as string,
      contact: `98400${String(i % 100000).padStart(5, '0')}`,
      stage: stages[i % stages.length] as string,
      waitingOn: 'team',
      handledBy: ['u-priya', 'u-arun', 'u-divya'][i % 3] as string,
      data: { propertyType: i % 2 ? 'apartment' : 'villa', size: '3bhk' },
      formVersion: 1,
    };
    rig.cache.putFromRemote('requirements', row);
  }
}

/** Puts the twelve sample properties into the rig's local copy, as the Phase 9 indexer will. */
export function seedSampleProperties(rig: Awaited<ReturnType<typeof makeBackendRig>>): void {
  rig.cache.replaceProperties(buildSampleProperties(rig.ctx.clock()), rig.ctx.clock().toISOString());
}
