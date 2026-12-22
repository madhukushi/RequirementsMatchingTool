import { ulid } from 'ulid';
import type { Requirement } from '../../src/shared/types';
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
  const engine = new SyncEngine(cache, adapter, { now: clock });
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
  };
  const services = createServices(ctx);
  return {
    ...services,
    ctx,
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
