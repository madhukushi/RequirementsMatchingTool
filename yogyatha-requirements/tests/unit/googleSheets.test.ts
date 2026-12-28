import { describe, expect, it } from 'vitest';
import { AuthExpiredError } from '../../src/main/google/GoogleHttp';
import { ConflictError, NotFoundError, OfflineError } from '../../src/main/storage/StorageAdapter';
import type { Requirement } from '../../src/shared/types';
import { makeRequirement } from './helpers';
import { makeGoogleRig } from './helpers/googleRig';

const draft = (o: Partial<Requirement> = {}) => {
  const { version: _v, ...row } = makeRequirement(o);
  return row;
};

describe('GoogleSheetsAdapter', () => {
  it('connect makes every tab with a header row, and can run again', async () => {
    const { fake, bookId, adapter } = await makeGoogleRig();
    const tabs = [...fake.book(bookId).tabs.keys()];
    expect(tabs).toEqual(
      expect.arrayContaining([
        'Requirements',
        'CallNotes',
        'Photos',
        'FormConfig',
        'Lists',
        'ListOptions',
        'Users',
        'AuditLog',
        'Computers',
      ]),
    );
    const header = fake.book(bookId).tabs.get('Requirements')?.rows[0];
    expect(header?.slice(0, 3)).toEqual(['id', 'version', 'createdAt']);
    await adapter.connect();
    expect(fake.book(bookId).tabs.get('Requirements')?.rows).toHaveLength(1);
  });

  it('creates a row at version 1 with the next record number, and keeps every value as it was', async () => {
    const { adapter } = await makeGoogleRig();
    const first = await adapter.create(
      'requirements',
      draft({
        data: { budget: { min: 1, max: 2 }, notes: '=SUM(A1)' },
        altContact: '9840011111',
        followUpOn: '2027-01-05',
      }),
    );
    expect(first.number).toBe('YR-0001');
    expect(first.version).toBe(1);
    const second = await adapter.create('requirements', draft({ name: 'Second' }));
    expect(second.number).toBe('YR-0002');

    const back = await adapter.get('requirements', first.id);
    expect(back).toEqual(first);
    expect(back?.contact).toBe('9840000112');
    expect(typeof back?.contact).toBe('string');
    expect(back?.data).toEqual({ budget: { min: 1, max: 2 }, notes: '=SUM(A1)' });
    expect(back?.deletedAt).toBeUndefined();
  });

  it('a retry of the same create returns the stored row and adds no second row', async () => {
    const { adapter, fake, bookId } = await makeGoogleRig();
    const row = draft();
    const a = await adapter.create('requirements', row);
    const b = await adapter.create('requirements', row);
    expect(b).toEqual(a);
    expect(fake.table(bookId, 'Requirements')).toHaveLength(1);
  });

  it('createMany writes a whole run in one request and numbers them in order', async () => {
    const { adapter, fake, bookId } = await makeGoogleRig();
    const before = fake.count.write;
    const rows = Array.from({ length: 50 }, (_, i) => draft({ name: `Person ${i}` }));
    const stored = await adapter.createMany('requirements', rows);
    expect(stored.map((r) => r.number)).toEqual(
      Array.from({ length: 50 }, (_, i) => `YR-${String(i + 1).padStart(4, '0')}`),
    );
    expect(fake.count.write - before).toBe(1);
    expect(fake.table(bookId, 'Requirements')).toHaveLength(50);
  });

  it('update raises the version, keeps the number and stops on a newer stored version', async () => {
    const { adapter } = await makeGoogleRig();
    const made = await adapter.create('requirements', draft());
    const mine = await adapter.update('requirements', { ...made, name: 'Changed', number: 'YR-9999' });
    expect(mine.version).toBe(2);
    expect(mine.number).toBe(made.number);

    await adapter.update('requirements', { ...mine, stage: 'called' }); // someone else gets to version 3
    await expect(adapter.update('requirements', { ...mine, name: 'Late' })).rejects.toBeInstanceOf(
      ConflictError,
    );
    await expect(adapter.update('requirements', { ...mine, id: 'nope' })).rejects.toBeInstanceOf(
      NotFoundError,
    );
  });

  it('delete, restore and purge', async () => {
    const { adapter, fake, bookId } = await makeGoogleRig();
    const a = await adapter.create('requirements', draft({ name: 'A' }));
    const b = await adapter.create('requirements', draft({ name: 'B' }));
    await adapter.softDelete('requirements', a.id, 'u-priya');
    const gone = await adapter.get('requirements', a.id);
    expect(gone?.deletedAt).toBeTruthy();
    expect(gone?.deletedBy).toBe('u-priya');
    expect(gone?.version).toBe(2);
    await adapter.restore('requirements', a.id);
    expect((await adapter.get('requirements', a.id))?.deletedAt).toBeUndefined();

    await adapter.purge('requirements', a.id);
    expect(await adapter.get('requirements', a.id)).toBeNull();
    expect((await adapter.get('requirements', b.id))?.name).toBe('B');
    expect(fake.table(bookId, 'Requirements')).toHaveLength(1);
  });

  it('list returns only what changed since, and includes deleted rows', async () => {
    const { adapter } = await makeGoogleRig();
    const a = await adapter.create('requirements', draft({ name: 'A' }));
    const all = await adapter.list('requirements');
    expect(all).toHaveLength(1);
    // Later than the overlap window, so the first row is out and the new one is in.
    const later = new Date(new Date(a.updatedAt).getTime() + 10 * 60_000).toISOString();
    expect(await adapter.list('requirements', { since: later })).toHaveLength(0);
    const b = await adapter.create('requirements', draft({ name: 'B' }));
    await adapter.softDelete('requirements', b.id, 'u');
    const changed = await adapter.list('requirements', { since: a.updatedAt });
    expect(changed.map((r) => r.name)).toContain('B');
    expect(changed.find((r) => r.name === 'B')?.deletedAt).toBeTruthy();
  });

  it('a pull re-reads a table only after the Sheet changed', async () => {
    const { adapter, fake } = await makeGoogleRig();
    await adapter.create('requirements', draft());
    await adapter.list('requirements');
    const reads = fake.count.read;
    await adapter.list('requirements');
    await adapter.list('requirements');
    expect(fake.count.read).toBe(reads);
    await adapter.create('requirements', draft({ name: 'New from here' }));
    await adapter.list('requirements');
    expect(fake.count.read).toBeGreaterThan(reads);
  });

  it('reads columns by name, so reordered and extra columns do not matter', async () => {
    const { adapter, fake, bookId } = await makeGoogleRig();
    const made = await adapter.create('requirements', draft({ name: 'Original' }));
    const sheet = fake.book(bookId).tabs.get('Requirements');
    if (!sheet) throw new Error('no sheet');
    // Move the name column to the end and add a column of notes, as someone in the browser might.
    const nameAt = sheet.rows[0]?.indexOf('name') ?? -1;
    for (const row of sheet.rows) {
      const [cell] = row.splice(nameAt, 1, '');
      row.push(cell ?? '');
    }
    sheet.rows[0]?.splice(nameAt, 1, 'internal notes');
    fake.book(bookId).modified += 1;

    const again = await adapter.get('requirements', made.id);
    expect(again?.name).toBeUndefined(); // header was renamed, so that column is no longer "name"
    const sheet2 = fake.book(bookId).tabs.get('Requirements');
    const header = sheet2?.rows[0] ?? [];
    expect(header).toContain('internal notes');
    // Writing adds the missing "name" column instead of failing.
    const saved = await adapter.update('requirements', { ...made, name: 'Renamed' });
    expect(saved.name).toBe('Renamed');
    expect((await adapter.get('requirements', made.id))?.name).toBe('Renamed');
  });

  it('adds a column when a row carries a field the Sheet does not have yet', async () => {
    const { adapter, fake, bookId } = await makeGoogleRig();
    await adapter.create('requirements', { ...draft(), brandNewField: 'x' } as never);
    expect(fake.book(bookId).tabs.get('Requirements')?.rows[0]).toContain('brandNewField');
  });

  it('finds a row that moved because rows were sorted or removed in the browser', async () => {
    const { adapter, fake, bookId } = await makeGoogleRig();
    const a = await adapter.create('requirements', draft({ name: 'A' }));
    const b = await adapter.create('requirements', draft({ name: 'B' }));
    const sheet = fake.book(bookId).tabs.get('Requirements');
    sheet?.rows.splice(1, 1); // someone deletes the first data row
    fake.book(bookId).modified += 1;
    const saved = await adapter.update('requirements', { ...b, name: 'B2' });
    expect(saved.name).toBe('B2');
    expect(await adapter.get('requirements', a.id)).toBeNull();
    expect(fake.table(bookId, 'Requirements').map((r) => r['name'])).toEqual(['B2']);
  });

  it('retries a quota error, gives up as offline after the waits, and reports a lost connection as offline', async () => {
    const { adapter, fake, sleeps } = await makeGoogleRig();
    fake.quotaErrors = 2;
    await adapter.create('requirements', draft());
    expect(sleeps).toEqual([1000, 3000]);

    fake.quotaErrors = 10;
    await expect(adapter.create('requirements', draft({ name: 'X' }))).rejects.toBeInstanceOf(OfflineError);
    fake.quotaErrors = 0;
    fake.offline = true;
    await expect(adapter.list('requirements')).rejects.toBeInstanceOf(OfflineError);
    expect((await adapter.health()).ok).toBe(false);
    fake.offline = false;
    expect((await adapter.health()).ok).toBe(true);
  });

  it('gets a new access token when Google refuses the old one, and asks to sign in again when it cannot', async () => {
    const { adapter, fake } = await makeGoogleRig();
    fake.expireAccessTokens();
    await adapter.create('requirements', draft()); // refreshed quietly
    fake.expireAccessTokens();
    fake.revokeRefreshTokens();
    await expect(adapter.list('requirements')).rejects.toBeInstanceOf(AuthExpiredError);
  });

  it('sends a file larger than 5 MB in the way Google asks for', async () => {
    const { adapter, fake } = await makeGoogleRig();
    const big = Buffer.alloc(6 * 1024 * 1024, 7);
    const { fileId } = await adapter.putFile('Files/YR-0148/Plan.pdf', big, 'application/pdf');
    expect(fake.files.get(fileId)).toMatchObject({ name: 'Plan.pdf', mime: 'application/pdf' });
    expect((await adapter.getFile(fileId)).equals(big)).toBe(true);
  });

  it('keeps files in folders under the shared Yogyatha folder', async () => {
    const { adapter, fake, folderId } = await makeGoogleRig();
    const { fileId } = await adapter.putFile(
      'Photos/YR-0148/front.jpg',
      Buffer.from([1, 2, 3, 250]),
      'image/jpeg',
    );
    expect((await adapter.getFile(fileId)).equals(Buffer.from([1, 2, 3, 250]))).toBe(true);
    const file = fake.files.get(fileId);
    expect(file?.name).toBe('front.jpg');
    const rec = fake.files.get(file?.parents[0] ?? '');
    expect(rec?.name).toBe('YR-0148');
    expect(fake.files.get(rec?.parents[0] ?? '')?.name).toBe('Photos');

    await adapter.putFile('Photos/YR-0148/side.jpg', Buffer.from([9]), 'image/jpeg');
    const folders = [...fake.files.values()].filter((f) => f.name === 'YR-0148');
    expect(folders).toHaveLength(1); // the folder is found again, not made twice
    expect(folders[0]?.parents).toHaveLength(1);
    expect(fake.files.get(fake.files.get(folders[0]?.id ?? '')?.parents[0] ?? '')?.parents).toEqual([
      folderId,
    ]);

    await adapter.deleteFile(fileId);
    await adapter.deleteFile(fileId); // already gone is fine
    await expect(adapter.getFile(fileId)).rejects.toBeTruthy();
  });

  it('lists the computers that use the Sheet and updates a computer instead of adding it again', async () => {
    const { adapter } = await makeGoogleRig();
    const info = {
      id: 'office',
      name: 'Office PC',
      userEmail: 'a@b.c',
      lastSeen: '2026-12-22T10:00:00.000Z',
      appVersion: '0.1.0',
      folders: ['D:\\Docs'],
      fileTypes: ['PDF'],
      fileCount: 4,
    };
    await adapter.heartbeat(info);
    await adapter.heartbeat({ ...info, fileCount: 9 });
    await adapter.heartbeat({ ...info, id: 'laptop', name: 'Laptop' });
    const all = await adapter.computers();
    expect(all.map((c) => c.id).sort()).toEqual(['laptop', 'office']);
    expect(all.find((c) => c.id === 'office')).toMatchObject({ fileCount: 9, folders: ['D:\\Docs'] });
  });
});
