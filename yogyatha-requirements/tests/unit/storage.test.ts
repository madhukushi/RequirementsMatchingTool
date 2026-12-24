import type { Requirement } from '../../src/shared/types';
import { ConflictError } from '../../src/main/storage/StorageAdapter';
import { makeRequirement, makeRig } from './helpers';

const now = '2026-12-22T09:30:00.000Z';

describe('MemoryAdapter', () => {
  it('creates at version 1 and replaces a provisional number with the next real one', async () => {
    const { adapter } = makeRig();
    await adapter.seed('requirements', [makeRequirement({ number: 'YR-0148', version: 1 })]);
    const { version: _v, ...row } = makeRequirement();
    const created = await adapter.create('requirements', row);
    expect(created.version).toBe(1);
    expect(created.number).toBe('YR-0149');
  });

  it('creating the same id twice is safe (a retried push)', async () => {
    const { adapter } = makeRig();
    const { version: _v, ...row } = makeRequirement();
    const a = await adapter.create('requirements', row);
    const b = await adapter.create('requirements', row);
    expect(b.number).toBe(a.number);
    expect(b.version).toBe(1);
  });

  it('update raises the version, and throws ConflictError with the stored row when the sent version is old', async () => {
    const { adapter } = makeRig();
    const { version: _v, ...row } = makeRequirement();
    const created = await adapter.create('requirements', row);
    const updated = await adapter.update('requirements', { ...created, name: 'A' });
    expect(updated.version).toBe(2);
    await expect(adapter.update('requirements', { ...created, name: 'B' })).rejects.toBeInstanceOf(
      ConflictError,
    );
    const err = await adapter.update('requirements', { ...created, name: 'B' }).catch((e: unknown) => e);
    expect((err as ConflictError<Requirement>).stored.name).toBe('A');
  });

  it('soft delete and restore keep the row and raise the version', async () => {
    const { adapter } = makeRig();
    const { version: _v, ...row } = makeRequirement();
    const created = await adapter.create('requirements', row);
    await adapter.softDelete('requirements', created.id, 'u-admin');
    const deleted = await adapter.get('requirements', created.id);
    expect(deleted?.deletedAt).toBeDefined();
    expect(deleted?.version).toBe(2);
    await adapter.restore('requirements', created.id);
    const restored = await adapter.get('requirements', created.id);
    expect(restored?.deletedAt).toBeUndefined();
    expect(restored?.version).toBe(3);
  });

  it('list since returns only newer rows, including deleted ones', async () => {
    const { adapter } = makeRig();
    const { version: _v, ...row } = makeRequirement();
    const a = await adapter.create('requirements', row);
    const { version: _w, ...row2 } = makeRequirement();
    await adapter.create('requirements', row2);
    await adapter.softDelete('requirements', a.id, 'u');
    const newer = await adapter.list('requirements', { since: a.updatedAt });
    expect(newer).toHaveLength(2);
    expect(newer.some((r) => r.deletedAt)).toBe(true);
  });
});

describe('LocalCache and SyncEngine', () => {
  it('create: saved on this PC at version 0, shared at version 1 with a real number after sync', async () => {
    const { cache, engine } = makeRig();
    const req = makeRequirement();
    cache.createLocal('requirements', req, now);
    expect(cache.get('requirements', req.id)?.version).toBe(0);
    expect(cache.outboxCount()).toBe(1);

    const status = await engine.syncNow();
    expect(status.kind).toBe('upToDate');
    expect(cache.outboxCount()).toBe(0);
    const stored = cache.get('requirements', req.id);
    expect(stored?.version).toBe(1);
    expect(stored?.number).toBe('YR-0001');
  });

  it('update: keeps the opened version locally and shares version + 1', async () => {
    const { cache, engine } = makeRig();
    const req = makeRequirement();
    cache.createLocal('requirements', req, now);
    await engine.syncNow();

    const opened = cache.get('requirements', req.id) as Requirement;
    cache.updateLocal('requirements', { ...opened, name: 'Karthik R' }, now);
    expect(cache.get('requirements', req.id)?.version).toBe(1);
    await engine.syncNow();
    expect(cache.get('requirements', req.id)).toMatchObject({ name: 'Karthik R', version: 2 });
  });

  it('two edits before a sync become one queued update with the first base version', async () => {
    const { cache, engine } = makeRig();
    const req = makeRequirement();
    cache.createLocal('requirements', req, now);
    await engine.syncNow();
    const opened = cache.get('requirements', req.id) as Requirement;
    cache.updateLocal('requirements', { ...opened, name: 'One' }, now);
    cache.updateLocal('requirements', { ...opened, name: 'Two' }, now);
    const queue = cache.outbox();
    expect(queue).toHaveLength(1);
    expect(queue[0]?.payload).toMatchObject({ name: 'Two', version: 1 });
  });

  it('edits to a not-yet-shared record are merged into its create, and a delete is shared as deleted', async () => {
    const { cache, engine, adapter } = makeRig();
    const req = makeRequirement();
    cache.createLocal('requirements', req, now);
    cache.updateLocal('requirements', { ...req, name: 'Edited' }, now);
    cache.softDeleteLocal('requirements', req.id, 'u-priya', now);
    expect(cache.outbox()).toHaveLength(1);
    await engine.syncNow();
    const shared = await adapter.get('requirements', req.id);
    expect(shared).toMatchObject({ name: 'Edited' });
    expect(shared?.deletedAt).toBeDefined();
  });

  it('soft delete then restore reach the shared database in order', async () => {
    const { cache, engine, adapter } = makeRig();
    const req = makeRequirement();
    cache.createLocal('requirements', req, now);
    await engine.syncNow();
    cache.softDeleteLocal('requirements', req.id, 'u-admin', now);
    expect(cache.list('requirements')).toHaveLength(0);
    expect(cache.list('requirements', { onlyDeleted: true })).toHaveLength(1);
    await engine.syncNow();
    expect((await adapter.get('requirements', req.id))?.deletedAt).toBeDefined();

    cache.restoreLocal('requirements', req.id, now);
    expect(cache.list('requirements')).toHaveLength(1);
    await engine.syncNow();
    expect((await adapter.get('requirements', req.id))?.deletedAt).toBeUndefined();
    expect(cache.get('requirements', req.id)?.version).toBe(3);
  });

  it('offline: keeps the edit, reports the waiting count, and catches up when the connection returns', async () => {
    const { cache, engine, adapter } = makeRig();
    adapter.setOffline(true);
    cache.createLocal('requirements', makeRequirement(), now);
    cache.createLocal('requirements', makeRequirement({ name: 'Second' }), now);
    expect(await engine.syncNow()).toEqual({ kind: 'offline', waiting: 2 });
    expect(cache.list('requirements')).toHaveLength(2);
    expect(cache.outbox()[0]?.attempts).toBe(1);

    adapter.setOffline(false);
    expect((await engine.syncNow()).kind).toBe('upToDate');
    expect(cache.outboxCount()).toBe(0);
    expect((await adapter.list('requirements')).map((r) => r.number)).toEqual(['YR-0001', 'YR-0002']);
  });

  it('pull: brings in rows other computers wrote, including deletes', async () => {
    const { cache, engine, adapter } = makeRig();
    const other = makeRequirement({ name: 'From another PC' });
    await adapter.writeAsOtherComputer('requirements', other);
    await engine.syncNow();
    expect(cache.get('requirements', other.id)?.name).toBe('From another PC');

    await adapter.softDelete('requirements', other.id, 'u-other');
    await engine.syncNow();
    expect(cache.list('requirements')).toHaveLength(0);
  });

  it('pull does not overwrite a record that has an unsent local edit', async () => {
    const { cache, engine, adapter } = makeRig();
    const req = makeRequirement();
    cache.createLocal('requirements', req, now);
    await engine.syncNow();
    const opened = cache.get('requirements', req.id) as Requirement;

    adapter.setOffline(true);
    cache.updateLocal('requirements', { ...opened, name: 'Local edit' }, now);
    adapter.setOffline(false);
    await adapter.writeAsOtherComputer('requirements', { ...opened, name: 'Remote edit' });
    await engine.syncNow();
    // The edit is not silently overwritten: it became a conflict.
    expect(cache.get('requirements', req.id)?.name).toBe('Local edit');
    expect(engine.conflicts()).toHaveLength(1);
  });

  it('shutdown waits for a sync in progress, and leaves what it did not reach queued', async () => {
    const { cache, engine, adapter } = makeRig();
    for (let i = 0; i < 5; i += 1) {
      cache.createLocal('requirements', makeRequirement({ id: `r${i}`, name: `Person ${i}` }), now);
    }
    // The shared database answers slowly, so the sync is still pushing when the app is closed.
    const create = adapter.create.bind(adapter) as (...args: unknown[]) => Promise<unknown>;
    (adapter as unknown as { create: typeof create }).create = async (...args) => {
      await new Promise<void>((resume) => setTimeout(resume, 10));
      return create(...args);
    };
    const running = engine.syncNow();
    await new Promise<void>((resume) => setTimeout(resume, 15));
    await engine.shutdown();
    // Nothing is still touching the database, so closing it now is safe.
    expect(() => cache.close()).not.toThrow();
    await running;
    // A closed engine starts no new sync.
    expect((await engine.syncNow()).kind).not.toBe('syncing');
  });

  describe('conflicts', () => {
    async function conflicted() {
      const rig = makeRig();
      const req = makeRequirement();
      rig.cache.createLocal('requirements', req, now);
      await rig.engine.syncNow();
      const opened = rig.cache.get('requirements', req.id) as Requirement;
      await rig.adapter.writeAsOtherComputer('requirements', { ...opened, name: 'Theirs', stage: 'called' });
      rig.cache.updateLocal('requirements', { ...opened, name: 'Mine', handledBy: 'u-arun' }, now);
      const status = await rig.engine.syncNow();
      return { ...rig, req, opened, status };
    }

    it('is reported, not overwritten, and shows both versions', async () => {
      const { engine, adapter, req, status } = await conflicted();
      expect(status).toMatchObject({ kind: 'problem' });
      const [c] = engine.conflicts();
      expect(c?.mine).toMatchObject({ name: 'Mine' });
      expect(c?.theirs).toMatchObject({ name: 'Theirs', stage: 'called' });
      expect((await adapter.get('requirements', req.id))?.name).toBe('Theirs');
    });

    it('Keep mine pushes my version on top of theirs', async () => {
      const { engine, adapter, cache, req } = await conflicted();
      const status = await engine.resolveConflict(engine.conflicts()[0]!.seq, { choice: 'mine' });
      expect(status.kind).toBe('upToDate');
      expect(await adapter.get('requirements', req.id)).toMatchObject({ name: 'Mine', version: 3 });
      expect(cache.get('requirements', req.id)?.version).toBe(3);
    });

    it('Use theirs drops my edit and keeps the shared copy', async () => {
      const { engine, cache, req } = await conflicted();
      await engine.resolveConflict(engine.conflicts()[0]!.seq, { choice: 'theirs' });
      expect(cache.get('requirements', req.id)).toMatchObject({ name: 'Theirs', version: 2 });
      expect(cache.outboxCount()).toBe(0);
    });

    it('Merge pushes the field-by-field choice', async () => {
      const { engine, adapter, req } = await conflicted();
      const c = engine.conflicts()[0]!;
      await engine.resolveConflict(c.seq, { choice: 'merge', merged: { ...c.theirs, handledBy: 'u-arun' } });
      expect(await adapter.get('requirements', req.id)).toMatchObject({
        name: 'Theirs',
        stage: 'called',
        handledBy: 'u-arun',
        version: 3,
      });
    });

    it('later edits to a conflicted record wait behind it', async () => {
      const { engine, cache, req, opened } = await conflicted();
      cache.softDeleteLocal('requirements', req.id, 'u-priya', now);
      await engine.syncNow();
      expect(cache.outbox().length).toBeGreaterThanOrEqual(2);
      expect(engine.conflicts()).toHaveLength(1);
      void opened;
    });
  });

  it('an edit made while its create is being pushed is not lost', async () => {
    const { cache, engine, adapter } = makeRig();
    const req = makeRequirement();
    cache.createLocal('requirements', req, now);
    const realCreate = adapter.create.bind(adapter);
    vi.spyOn(adapter, 'create').mockImplementationOnce(async (table, row) => {
      cache.updateLocal('requirements', { ...req, name: 'Typed during sync' }, now);
      return realCreate(table, row);
    });
    await engine.syncNow();
    expect(cache.outbox()).toHaveLength(1);
    expect(cache.get('requirements', req.id)).toMatchObject({ name: 'Typed during sync', version: 1 });

    await engine.syncNow();
    expect(cache.outboxCount()).toBe(0);
    expect(await adapter.get('requirements', req.id)).toMatchObject({
      name: 'Typed during sync',
      version: 2,
    });
  });

  it('reports syncing and then the result', async () => {
    const { engine, statuses } = makeRig();
    await engine.syncNow();
    expect(statuses).toEqual(['syncing', 'upToDate']);
  });

  it('joins a sync that is already running', async () => {
    const { engine, adapter } = makeRig();
    const a = engine.syncNow();
    const b = engine.syncNow();
    expect(a).toBe(b);
    await a;
    expect(adapter.calls).toBeGreaterThan(0);
  });

  describe('drafts', () => {
    it('Save keeps a draft on this PC and does not queue anything for the shared database', () => {
      const { cache } = makeRig();
      cache.saveDraft('requirements', 'r1', { name: 'Half done' }, 0, now);
      expect(cache.outboxCount()).toBe(0);
      expect(cache.getDraft('requirements', 'r1')?.body).toEqual({ name: 'Half done' });
    });

    it('remembers the version the draft began on, even after more saves', () => {
      const { cache } = makeRig();
      cache.saveDraft('requirements', 'r1', { name: 'A' }, 3, now);
      cache.saveDraft('requirements', 'r1', { name: 'B' }, 5, '2026-12-22T10:00:00.000Z');
      expect(cache.getDraft('requirements', 'r1')).toMatchObject({
        baseVersion: 3,
        body: { name: 'B' },
        startedAt: now,
      });
    });

    it('survives closing and reopening the database file', async () => {
      const { mkdtempSync, rmSync } = await import('node:fs');
      const { tmpdir } = await import('node:os');
      const { join } = await import('node:path');
      const { LocalCache } = await import('../../src/main/storage/LocalCache');
      const dir = mkdtempSync(join(tmpdir(), 'yogyatha-'));
      try {
        const path = join(dir, 'cache.db');
        const first = LocalCache.open(path);
        first.saveDraft('requirements', 'r1', { name: 'Kept' }, 0, now);
        first.createLocal('requirements', makeRequirement(), now);
        first.close();
        const second = LocalCache.open(path);
        expect(second.getDraft('requirements', 'r1')?.body).toEqual({ name: 'Kept' });
        expect(second.outboxCount()).toBe(1);
        second.close();
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });
  });
});
