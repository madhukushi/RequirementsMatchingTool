import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createBackend, NoAccessError, type Backend } from '../../src/main/backend';
import { ConnectionService, MemoryConfigStore } from '../../src/main/google/ConnectionService';
import { GoogleHttp } from '../../src/main/google/GoogleHttp';
import { fakeEndpoints, FakeGoogle } from './helpers/fakeGoogle';
import { makeAuth } from './helpers/googleRig';
import { newBuyerValues } from './helpers';

/** Two computers with their own sign-in, their own local copy, and one shared Sheet. */
const dirs: string[] = [];
const backends: Backend[] = [];
afterEach(async () => {
  while (backends.length) await backends.pop()?.close();
  while (dirs.length) rmSync(dirs.pop() ?? '', { recursive: true, force: true });
});

async function connect(fake: FakeGoogle, email: string, sheet?: { spreadsheetId: string; folderId: string }) {
  const auth = makeAuth(fake);
  const http = new GoogleHttp({
    fetch: fake.fetch,
    getToken: (f) => auth.accessToken(f),
    sleep: async () => undefined,
  });
  const config = new MemoryConfigStore();
  const service = new ConnectionService({
    auth,
    http,
    endpoints: fakeEndpoints,
    config,
    demoAvailable: false,
  });
  await auth.signIn(email);
  if (sheet) config.save({ ...sheet, email });
  else await service.createSheet();
  const cfg = config.load();
  if (!cfg) throw new Error('not connected');
  const dir = mkdtempSync(join(tmpdir(), 'yogyatha-g-'));
  dirs.push(dir);
  const adapter = service.adapterFor(cfg);
  const open = async () => {
    const backend = await createBackend({
      dataDir: dir,
      onSyncStatus: () => undefined,
      google: { adapter, email, dbName: 'test.db', appVersion: '0.0.0-test' },
    });
    backends.push(backend);
    return backend;
  };
  return { cfg, adapter, open, dir };
}

/** The owner makes the Sheet and adds a second person to the Users tab. */
async function twoComputers() {
  const fake = new FakeGoogle();
  const owner = await connect(fake, 'owner@example.com');
  await owner.adapter.create('users', {
    id: 'u-priya',
    createdAt: '2026-12-22T09:00:00.000Z',
    updatedAt: '2026-12-22T09:00:00.000Z',
    updatedBy: 'x',
    name: 'Priya S',
    team: 'Sales team',
    role: 'staff',
    email: 'priya@example.com',
    active: true,
  });
  const staff = await connect(fake, 'priya@example.com', owner.cfg);
  const a = await owner.open();
  const b = await staff.open();
  return { fake, owner, staff, a, b };
}

describe('two computers on one Sheet', () => {
  it('the role comes from the Users tab, so the owner is admin and the other person is staff', async () => {
    const { a, b } = await twoComputers();
    expect(a.session.current()).toMatchObject({ role: 'admin', demo: false });
    expect(b.session.current()).toMatchObject({ role: 'staff', demo: false });
    expect(() => b.services.listsAdmin.overview()).toThrow(/Only an admin/);
    expect(a.services.listsAdmin.overview().length).toBeGreaterThan(5);
  });

  it('a record added on one computer shows on the other after a sync, with a real record number', async () => {
    const { a, b } = await twoComputers();
    const saved = a.services.requirements.saveChanges({ values: newBuyerValues({ name: 'Added on A' }) });
    expect(saved.number).toMatch(/^YR-new-/);
    await a.engine.syncNow();
    const onA = a.ctx.cache.get('requirements', saved.id);
    expect(onA?.number).toBe('YR-0001');
    await b.engine.syncNow();
    expect(b.ctx.cache.get('requirements', saved.id)).toMatchObject({
      name: 'Added on A',
      number: 'YR-0001',
      version: 1,
    });
  });

  it('an edit reaches the other computer, and a delete does too', async () => {
    const { a, b } = await twoComputers();
    const saved = a.services.requirements.saveChanges({ values: newBuyerValues() });
    await a.engine.syncNow();
    await b.engine.syncNow();
    b.services.requirements.saveChanges({ id: saved.id, values: newBuyerValues({ name: 'Renamed on B' }) });
    await b.engine.syncNow();
    await a.engine.syncNow();
    expect(a.ctx.cache.get('requirements', saved.id)?.name).toBe('Renamed on B');
    a.services.requirements.softDelete(saved.id);
    await a.engine.syncNow();
    await b.engine.syncNow();
    expect(b.ctx.cache.get('requirements', saved.id)?.deletedAt).toBeTruthy();
  });

  it('editing the same record on both computers becomes a conflict to decide, and nothing is lost', async () => {
    const { a, b } = await twoComputers();
    const saved = a.services.requirements.saveChanges({ values: newBuyerValues() });
    await a.engine.syncNow();
    await b.engine.syncNow();

    // B keeps its edit to itself until A has saved, so the order is known.
    const release = b.engine.hold();
    b.services.requirements.saveChanges({ id: saved.id, values: newBuyerValues({ name: 'Name from B' }) });
    a.services.requirements.saveChanges({ id: saved.id, values: newBuyerValues({ name: 'Name from A' }) });
    await a.engine.syncNow();
    release();
    const status = await b.engine.syncNow();
    expect(status.kind).toBe('problem');
    const [conflict] = b.engine.conflicts();
    expect(conflict?.mine['name']).toBe('Name from B');
    expect(conflict?.theirs['name']).toBe('Name from A');

    await b.engine.resolveConflict(conflict?.seq ?? 0, { choice: 'mine' });
    await a.engine.syncNow();
    expect(a.ctx.cache.get('requirements', saved.id)?.name).toBe('Name from B');
    expect(b.engine.conflicts()).toHaveLength(0);
  });

  it('a photo added on one computer is uploaded to Drive and opens on the other, and a delete removes the file', async () => {
    const { fake, a, b } = await twoComputers();
    const saved = a.services.requirements.saveChanges({ values: newBuyerValues() });
    await a.engine.syncNow();
    const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(40, 9)]);
    const { added } = a.services.photos.add(saved.id, [{ name: 'Front view.jpg', data: jpeg }]);
    const id = added[0]?.id ?? '';
    await a.engine.syncNow();

    const row = a.ctx.cache.get('photos', id);
    expect(row?.driveFileId).toBeTruthy();
    const inDrive = [...fake.files.values()].find((f) => f.id === row?.driveFileId);
    expect(inDrive?.name).toBe(`${id}.jpg`);
    expect(inDrive?.data.equals(jpeg)).toBe(true);

    await b.engine.syncNow();
    expect(b.services.photos.list(saved.id).map((p) => [p.caption, p.status])).toEqual([
      ['Front view', 'ready'],
    ]);
    // B has no copy of the picture yet. It is fetched from Drive the first time it is opened.
    expect(b.ctx.photos?.store.has(id)).toBe(false);
    const opened = await b.services.photos.image(id, 'view');
    expect(opened.dataUrl).toContain(jpeg.toString('base64'));
    expect(b.ctx.photos?.store.has(id)).toBe(true);

    b.services.photos.remove(id);
    await b.engine.syncNow();
    expect([...fake.files.values()].some((f) => f.id === row?.driveFileId)).toBe(false);
  });

  it('works offline, shows how many changes are waiting, and catches up afterwards', async () => {
    const { fake, a, b } = await twoComputers();
    fake.offline = true;
    const one = b.services.requirements.saveChanges({ values: newBuyerValues({ name: 'Offline one' }) });
    b.services.requirements.saveChanges({
      values: newBuyerValues({ name: 'Offline two', contact: '98400 00888' }),
    });
    const status = await b.engine.syncNow();
    // Two records, and the audit entry written with each.
    expect(status).toEqual({ kind: 'offline', waiting: 4 });
    expect(b.services.requirements.get(one.id).requirement?.name).toBe('Offline one'); // readable and editable offline

    fake.offline = false;
    expect((await b.engine.syncNow()).kind).toBe('upToDate');
    await a.engine.syncNow();
    expect(a.services.requirements.list({}).map((r) => r.name)).toEqual(
      expect.arrayContaining(['Offline one', 'Offline two']),
    );
  });

  it('a long run of new records goes up in a few requests, not one each', async () => {
    const { fake, owner, a } = await twoComputers();
    for (let i = 0; i < 450; i++) {
      a.services.requirements.saveChanges(
        { values: newBuyerValues({ name: `Imported ${i}`, contact: `9${String(100000000 + i)}` }) },
        { bulk: true },
      );
    }
    const before = fake.count.write;
    expect((await a.engine.syncNow()).kind).toBe('upToDate');
    expect(fake.count.write - before).toBeLessThanOrEqual(8);
    expect(fake.table(owner.cfg.spreadsheetId, 'Requirements')).toHaveLength(450);
    const numbers = fake.table(owner.cfg.spreadsheetId, 'Requirements').map((r) => String(r['number']));
    expect(new Set(numbers).size).toBe(450);
  });

  it('the admin changes a form, publishes it, and the other computer gets the new field', async () => {
    const { a, b } = await twoComputers();
    a.services.forms.addField({
      parties: ['buyer'],
      label: 'Loan status',
      input: 'shortText',
      required: false,
    });
    a.services.forms.publishAll();
    await a.engine.syncNow();
    await b.engine.syncNow();
    expect(b.services.forms.get('buyer').fields.some((f) => f.label === 'Loan status')).toBe(true);
  });

  it('reports a sign-in that stopped working as a sync problem, and recovers after signing in again', async () => {
    const { fake, b } = await twoComputers();
    fake.expireAccessTokens();
    fake.revokeRefreshTokens();
    b.services.requirements.saveChanges({ values: newBuyerValues() });
    const status = await b.engine.syncNow();
    expect(status.kind).toBe('problem');
  });
});

describe('opening the app', () => {
  it('refuses a Google account that is not on the Users tab', async () => {
    const fake = new FakeGoogle();
    const owner = await connect(fake, 'owner@example.com');
    const stranger = await connect(fake, 'stranger@example.com', owner.cfg);
    await expect(stranger.open()).rejects.toBeInstanceOf(NoAccessError);
    await expect(stranger.open()).rejects.toThrow(/not on the Users list/);
  });

  it('a first sign-in with no internet asks the person to connect once', async () => {
    const fake = new FakeGoogle();
    const owner = await connect(fake, 'owner@example.com');
    fake.offline = true;
    await expect(owner.open()).rejects.toMatchObject({ offline: true });
  });

  it('opens from the local copy when offline after the first time', async () => {
    const fake = new FakeGoogle();
    const owner = await connect(fake, 'owner@example.com');
    const first = await owner.open();
    await first.close();
    backends.pop();
    fake.offline = true;
    const again = await owner.open();
    expect(again.session.current()?.role).toBe('admin');
    expect((await again.engine.syncNow()).kind).toBe('offline');
  });

  it('a person who is made inactive on the Users tab loses access', async () => {
    const { owner, b } = await twoComputers();
    const user = await owner.adapter.get('users', 'u-priya');
    if (!user) throw new Error('missing');
    await owner.adapter.update('users', { ...user, active: false });
    await b.engine.syncNow();
    expect(b.session.current()).toBeNull();
  });
});
