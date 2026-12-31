import { describe, expect, it } from 'vitest';
import { GoogleDriveAdapter } from '../../src/main/google/GoogleDriveAdapter';
import { GoogleHttp, type FetchLike } from '../../src/main/google/GoogleHttp';
import { ConflictError, NotFoundError } from '../../src/main/storage/StorageAdapter';
import type { Requirement } from '../../src/shared/types';
import { makeRequirement } from './helpers';
import { FakeGoogle, fakeEndpoints } from './helpers/fakeGoogle';
import { makeAuth } from './helpers/googleRig';

interface TestDriveFile {
  id: string;
  name: string;
  parents: string[];
  data: Buffer;
  mime: string;
  version: number;
}

function makeDriveFetch(fake: FakeGoogle) {
  const files = new Map<string, TestDriveFile>();
  const pending = new Map<string, Omit<TestDriveFile, 'id' | 'version' | 'data'>>();
  let nextId = 0;
  const save = (
    metadata: { name: string; parents?: string[] },
    data: Buffer,
    mime: string,
    id?: string,
  ) => {
    const fileId = id ?? `drive-file-${++nextId}`;
    const previous = files.get(fileId);
    files.set(fileId, {
      id: fileId,
      name: metadata.name,
      parents: metadata.parents ?? previous?.parents ?? [],
      data,
      mime,
      version: (previous?.version ?? 0) + 1,
    });
    return fileId;
  };
  const json = (body: unknown, status = 200, headers: HeadersInit = {}) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });

  const fetch: FetchLike = async (input, init = {}) => {
    const url = new URL(input);
    const method = (init.method ?? 'GET').toUpperCase();
    const requestHeaders = new Headers(init.headers);

    if (input.startsWith(fakeEndpoints.upload)) {
      if (url.searchParams.get('uploadType') === 'resumable') {
        if (method === 'POST') {
          const metadata = JSON.parse(String(init.body)) as { name: string; parents: string[] };
          const key = `upload-${++nextId}`;
          pending.set(key, { ...metadata, mime: requestHeaders.get('x-upload-content-type') ?? 'application/octet-stream' });
          return new Response(null, {
            status: 200,
            headers: { location: `${fakeEndpoints.upload}/files?uploadType=resumable&upload_id=${key}` },
          });
        }
        const key = url.searchParams.get('upload_id') ?? '';
        const metadata = pending.get(key);
        if (!metadata) return json({ error: { message: 'Upload not found' } }, 404);
        const id = save(metadata, Buffer.from(init.body as Uint8Array), metadata.mime);
        pending.delete(key);
        return json({ id });
      }

      const match = /\/files(?:\/([^/]+))?$/.exec(url.pathname);
      const body = Buffer.from(init.body as Uint8Array).toString('latin1');
      const boundary = /boundary=([^;]+)/i.exec(requestHeaders.get('content-type') ?? '')?.[1] ?? '';
      const parts = body.split(`--${boundary}`).slice(1, -1);
      const metadataPart = parts[0] ?? '';
      const dataPart = parts[1] ?? '';
      const metadataText = metadataPart.split('\r\n\r\n')[1]?.replace(/\r\n$/, '') ?? '{}';
      const metadata = JSON.parse(metadataText) as { name: string; parents?: string[] };
      const mime = /content-type: ([^\r\n]+)/i.exec(dataPart)?.[1] ?? 'application/octet-stream';
      const dataStart = dataPart.indexOf('\r\n\r\n') + 4;
      const data = Buffer.from(dataPart.slice(dataStart).replace(/\r\n$/, ''), 'latin1');
      const id = save(metadata, data, mime, match?.[1]);
      return json({ id });
    }

    if (url.pathname === '/drive/v3/files' && method === 'GET') {
      const query = url.searchParams.get('q') ?? '';
      if (query.includes('mimeType=')) return fake.fetch(input, init);
      const parent = /'([^']+)' in parents/.exec(query)?.[1];
      const name = /name='((?:[^'\\]|\\.)*)'/.exec(query)?.[1]?.replace(/\\'/g, "'");
      return json({
        files: [...files.values()]
          .filter((file) => (!parent || file.parents.includes(parent)) && (!name || file.name === name))
          .map(({ id, name: fileName, version }) => ({ id, name: fileName, version: String(version) })),
      });
    }

    const fileMatch = /\/drive\/v3\/files\/([^/]+)$/.exec(url.pathname);
    if (fileMatch) {
      const id = decodeURIComponent(fileMatch[1] ?? '');
      const file = files.get(id);
      if (!file) return fake.fetch(input, init);
      if (method === 'DELETE') {
        files.delete(id);
        return new Response(null, { status: 204 });
      }
      if (url.searchParams.get('alt') === 'media') {
        return new Response(new Uint8Array(file.data), {
          headers: { etag: `"v${file.version}"`, 'content-type': file.mime },
        });
      }
    }
    return fake.fetch(input, init);
  };

  return { fetch, files };
}

async function makeDriveRig() {
  const fake = new FakeGoogle();
  const folderId = fake.createFolder('Shared Yogyatha');
  const auth = makeAuth(fake);
  await auth.signIn('owner@example.com');
  const drive = makeDriveFetch(fake);
  const http = new GoogleHttp({
    fetch: drive.fetch,
    getToken: (force) => auth.accessToken(force),
    sleep: async () => undefined,
  });
  let time = Date.parse('2026-12-22T09:00:00.000Z');
  const adapter = new GoogleDriveAdapter({
    http,
    endpoints: fakeEndpoints,
    folderId,
    clock: () => new Date((time += 1000)),
  });
  await adapter.connect();
  return { adapter, drive, fake, folderId };
}

const draft = (overrides: Partial<Requirement> = {}) => {
  const { version: _version, ...row } = makeRequirement(overrides);
  return row;
};

describe('GoogleDriveAdapter', () => {
  it('creates one JSON file per record, is retry-safe, numbers provisional requirements, and lists by update time', async () => {
    const { adapter, drive, fake, folderId } = await makeDriveRig();
    const initial = draft({ number: 'YR-new-first', name: 'First' });
    const first = await adapter.create('requirements', initial);
    expect(first).toMatchObject({ version: 1, number: 'YR-0001', name: 'First' });
    expect((await adapter.create('requirements', initial)).id).toBe(first.id);
    const second = await adapter.create('requirements', draft({ number: 'YR-new-next', name: 'Second' }));
    expect(second.number).toBe('YR-0002');
    expect(drive.files.size).toBe(2);
    expect(await adapter.list('requirements')).toHaveLength(2);
    expect(await adapter.get('requirements', first.id)).toEqual(first);

    const tableFolder = [...fake.files.values()].find(
      (file) => file.name === 'Requirements' && file.parents.includes(folderId),
    );
    expect(tableFolder).toBeDefined();
  });

  it('updates versions, detects stale writes, and supports soft-delete, restore, and purge', async () => {
    const { adapter, drive } = await makeDriveRig();
    const made = await adapter.create('requirements', draft());
    const changed = await adapter.update('requirements', { ...made, name: 'Changed' });
    expect(changed.version).toBe(2);
    expect(changed.name).toBe('Changed');
    await expect(adapter.update('requirements', made)).rejects.toBeInstanceOf(ConflictError);

    await adapter.softDelete('requirements', made.id, 'user-1');
    expect((await adapter.get('requirements', made.id))?.deletedBy).toBe('user-1');
    await adapter.restore('requirements', made.id);
    expect((await adapter.get('requirements', made.id))?.deletedAt).toBeUndefined();
    await adapter.purge('requirements', made.id);
    expect(await adapter.get('requirements', made.id)).toBeNull();
    await expect(adapter.update('requirements', changed)).rejects.toBeInstanceOf(NotFoundError);
    expect(drive.files.size).toBe(0);
  });

  it('persists computers as separate JSON files and stores binary files under Photos/Files', async () => {
    const { adapter, drive, fake, folderId } = await makeDriveRig();
    const computer = {
      id: 'office',
      name: 'Office PC',
      userEmail: 'person@example.com',
      lastSeen: '2026-12-22T10:00:00.000Z',
      appVersion: '1.0.0',
      folders: ['D:\\Docs'],
      fileTypes: ['PDF'],
      fileCount: 2,
    };
    await adapter.heartbeat(computer);
    await adapter.heartbeat({ ...computer, fileCount: 5 });
    expect(await adapter.computers()).toEqual([{ ...computer, fileCount: 5 }]);

    const content = Buffer.from([0, 1, 2, 250, 255]);
    const photo = await adapter.putFile('Photos/YR-0148/front.jpg', content, 'image/jpeg');
    expect(await adapter.getFile(photo.fileId)).toEqual(content);
    const photoFile = drive.files.get(photo.fileId);
    const photoFolder = fake.files.get(photoFile?.parents[0] ?? '');
    expect(photoFolder?.name).toBe('YR-0148');
    expect(fake.files.get(photoFolder?.parents[0] ?? '')?.name).toBe('Photos');
    await adapter.deleteFile(photo.fileId);
    await adapter.deleteFile(photo.fileId);

    const docs = await adapter.putFile('Files/YR-0148/plan.pdf', content, 'application/pdf');
    const docsFile = drive.files.get(docs.fileId);
    const docsFolder = fake.files.get(docsFile?.parents[0] ?? '');
    expect(fake.files.get(docsFolder?.parents[0] ?? '')?.name).toBe('Files');
    expect(
      [...fake.files.values()]
        .filter((file) => file.parents.includes(folderId))
        .map((file) => file.name),
    ).toEqual(expect.arrayContaining(['Computers', 'Photos', 'Files']));
  });

  it('uses resumable uploads for large binary files', async () => {
    const { adapter } = await makeDriveRig();
    const data = Buffer.alloc(5 * 1024 * 1024 + 1, 17);
    const { fileId } = await adapter.putFile('Files/large.bin', data, 'application/octet-stream');
    expect((await adapter.getFile(fileId)).equals(data)).toBe(true);
  }, 30_000);
});
