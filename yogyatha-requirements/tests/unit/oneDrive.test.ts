import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  OneDriveAuth,
  MemoryOneDriveTokenStore,
  SafeStorageOneDriveTokenStore,
} from '../../src/main/oneDrive/OneDriveAuth';
import { OneDriveHttp } from '../../src/main/oneDrive/OneDriveHttp';
import { OneDriveAdapter } from '../../src/main/oneDrive/OneDriveWorkbookAdapter';
import { oneDriveShareIdFrom, oneDriveWorkbookUrl } from '../../src/main/oneDrive/OneDriveLinks';
import { ConflictError, OfflineError } from '../../src/main/storage/StorageAdapter';
import type { Requirement } from '../../src/shared/types';

class FakeDrive {
  bytes: Buffer | null = null;
  version = 0;
  failWrites = false;

  readonly fetch = async (input: string, init: RequestInit = {}): Promise<Response> => {
    const url = new URL(input);
    const method = init.method ?? 'GET';
    if (url.pathname.endsWith('/content') && method === 'GET') {
      if (!this.bytes) return new Response('', { status: 404 });
      return new Response(this.bytes as unknown as BodyInit, { headers: { etag: this.etag } });
    }
    if ((url.pathname.endsWith('/content') || url.pathname.includes('/root:/')) && method === 'PUT') {
      if (this.failWrites) return new Response('', { status: 503 });
      const headers = new Headers(init.headers);
      if (headers.get('if-match') && headers.get('if-match') !== this.etag)
        return new Response('', { status: 412 });
      if (headers.get('if-none-match') === '*' && this.bytes) return new Response('', { status: 412 });
      this.bytes = Buffer.from(await new Response(init.body as unknown as BodyInit).arrayBuffer());
      this.version += 1;
      return Response.json({ id: 'workbook', eTag: this.etag });
    }
    if (method === 'GET' && (url.pathname.includes('/items/') || url.pathname.includes('/root:/'))) {
      if (!this.bytes) return new Response('', { status: 404 });
      return Response.json({ id: 'workbook', eTag: this.etag });
    }
    return new Response('', { status: 404 });
  };

  private get etag(): string {
    return `"version-${this.version}"`;
  }
}

function adapterFor(drive: FakeDrive, clock?: () => Date): OneDriveAdapter {
  const http = new OneDriveHttp({
    graphBase: 'https://graph.test/v1.0',
    getToken: async () => 'test-token',
    fetch: drive.fetch,
  });
  return new OneDriveAdapter({ http, workbookPath: 'Shared/Yogyatha.xlsx', clock });
}

const requirement = (id: string, name: string, version = 0): Requirement => ({
  id,
  version,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  updatedBy: 'user',
  number: 'YR-new-test',
  party: 'buyer',
  name,
  locationText: 'Chennai',
  contact: '9876543210',
  stage: 'new',
  waitingOn: 'team',
  handledBy: 'user',
  data: { budget: { low: 100, high: 200 } },
  formVersion: 1,
});

describe('OneDrive auth', () => {
  it('uses PKCE, obtains the signed-in email, rotates refresh tokens, and clears on sign-out', async () => {
    const store = new MemoryOneDriveTokenStore();
    const calls: { url: string; init?: RequestInit }[] = [];
    const fetch = async (url: string, init?: RequestInit): Promise<Response> => {
      calls.push({ url, init });
      if (url.includes('/token')) {
        const form = new URLSearchParams(String(init?.body));
        if (form.get('grant_type') === 'authorization_code') {
          const verifier = form.get('code_verifier') ?? '';
          const challenge = createHash('sha256').update(verifier).digest('base64url');
          expect(challenge).toBe(authorization.searchParams.get('code_challenge'));
          expect(form.get('redirect_uri')).toBe(authorization.searchParams.get('redirect_uri'));
          return Response.json({ access_token: 'access-one', refresh_token: 'refresh-one', expires_in: 1 });
        }
        expect(form.get('refresh_token')).toBe('refresh-one');
        return Response.json({ access_token: 'access-two', refresh_token: 'refresh-two', expires_in: 3600 });
      }
      return Response.json({ mail: null, userPrincipalName: 'Person@Example.com' });
    };
    let authorization = new URL('https://login.microsoftonline.com/common/oauth2/v2.0/authorize');
    const auth = new OneDriveAuth({
      clientId: 'desktop-client',
      fetch,
      store,
      openUrl: async (url) => {
        authorization = new URL(url);
        expect(authorization.searchParams.get('code_challenge_method')).toBe('S256');
        expect(authorization.searchParams.get('scope')).toContain('offline_access');
        // Microsoft accepts any port only when the address is "localhost", not 127.0.0.1.
        expect(authorization.searchParams.get('redirect_uri')).toMatch(/^http:\/\/localhost:\d+\/callback$/);
        const callback = new URL(authorization.searchParams.get('redirect_uri')!);
        callback.searchParams.set('code', 'one-time-code');
        callback.searchParams.set('state', authorization.searchParams.get('state')!);
        const response = await globalThis.fetch(`${callback.origin}${callback.pathname}${callback.search}`);
        expect(response.ok).toBe(true);
      },
      now: () => 10_000,
    });

    await expect(auth.signIn()).resolves.toEqual({ email: 'person@example.com' });
    expect(auth.configured).toBe(true);
    expect(auth.isSignedIn()).toBe(true);
    expect(auth.email()).toBe('person@example.com');
    await expect(auth.accessToken()).resolves.toBe('access-two');
    expect(store.load()?.refreshToken).toBe('refresh-two');
    expect(calls.some((call) => call.url.includes('/me?'))).toBe(true);
    auth.signOut();
    expect(auth.isSignedIn()).toBe(false);
    expect(auth.email()).toBeNull();
  });

  it('encrypts refresh credentials through the injected safeStorage interface', () => {
    let stored: string | null = null;
    const persistence = {
      read: () => stored,
      write: (value: string) => {
        stored = value;
      },
      clear: () => {
        stored = null;
      },
    };
    const safeStorage = {
      isEncryptionAvailable: () => true,
      encryptString: (value: string) => Buffer.from(`encrypted:${value}`),
      decryptString: (value: Buffer) => value.toString().replace(/^encrypted:/, ''),
    };
    const store = new SafeStorageOneDriveTokenStore(safeStorage, persistence);
    store.save({ refreshToken: 'private-refresh-token', email: 'person@example.com' });
    expect(stored).not.toContain('private-refresh-token');
    expect(store.load()).toEqual({ refreshToken: 'private-refresh-token', email: 'person@example.com' });
    store.clear();
    expect(store.load()).toBeNull();
  });

  it('cancels a pending loopback sign-in', async () => {
    const auth = new OneDriveAuth({
      clientId: 'desktop-client',
      fetch: async () => Response.json({}),
      store: new MemoryOneDriveTokenStore(),
      openUrl: async () => {},
      signInTimeoutMs: 10_000,
    });
    const pending = auth.signIn();
    await new Promise((resolve) => setTimeout(resolve, 0));
    auth.cancelSignIn();
    await expect(pending).rejects.toMatchObject({ code: 'CANCELLED' });
  });
});

describe('OneDrive share links', () => {
  it('accepts Microsoft HTTPS workbook links and creates a Graph share id', () => {
    const link = 'https://contoso.sharepoint.com/:x:/s/team/EXAMPLE?e=abc';
    const shareId = oneDriveShareIdFrom(link);
    expect(oneDriveWorkbookUrl(link)).toBe(link);
    expect(shareId).toBe(`u!${Buffer.from(link).toString('base64url')}`);
  });

  it('rejects non-Microsoft and non-HTTPS links', () => {
    expect(oneDriveWorkbookUrl('http://1drv.ms/example')).toBeNull();
    expect(oneDriveWorkbookUrl('https://example.com/workbook.xlsx')).toBeNull();
    expect(oneDriveShareIdFrom('https://example.com/workbook.xlsx')).toBeNull();
  });
});

describe('OneDrive workbook storage', () => {
  it('persists records, computers and chunked binary files in the workbook and reports stale versions', async () => {
    const drive = new FakeDrive();
    let now = new Date('2026-01-01T00:00:00.000Z');
    const clock = () => new Date(now);
    const first = adapterFor(drive, clock);
    await first.connect();
    expect(await first.isEmpty()).toBe(true);
    const created = await first.create('requirements', requirement('req-1', 'First'));
    expect(await first.isEmpty()).toBe(false);
    expect(created.number).toBe('YR-0001');
    expect(created.version).toBe(1);
    expect((await first.create('requirements', requirement('req-1', 'Ignored'))).name).toBe('First');

    const second = adapterFor(drive, clock);
    const loaded = await second.get('requirements', 'req-1');
    expect(loaded?.data).toEqual({ budget: { low: 100, high: 200 } });
    now = new Date('2026-01-01T00:01:00.000Z');
    const edited = await second.update('requirements', { ...loaded!, name: 'Changed' });
    await expect(first.update('requirements', { ...created, name: 'Stale' })).rejects.toBeInstanceOf(
      ConflictError,
    );
    expect(edited.version).toBe(2);

    const computer = {
      id: 'pc-1',
      name: 'Office',
      userEmail: 'person@example.com',
      lastSeen: now.toISOString(),
      appVersion: '1.0',
      folders: ['C:\\\\requirements'],
      fileTypes: ['pdf'],
      fileCount: 3,
    };
    await first.heartbeat(computer);
    expect(await second.computers()).toEqual([computer]);

    const data = Buffer.alloc(20_123);
    for (let i = 0; i < data.length; i++) data[i] = i % 251;
    const file = await first.putFile('photos/house.bin', data, 'application/octet-stream');
    expect(await second.getFile(file.fileId)).toEqual(data);
    await second.deleteFile(file.fileId);
    await expect(first.getFile(file.fileId)).rejects.toThrow(/not found/);
  });

  it('surfaces failed workbook writes instead of reporting success', async () => {
    const drive = new FakeDrive();
    const adapter = adapterFor(drive);
    await adapter.connect();
    drive.failWrites = true;
    await expect(adapter.create('requirements', requirement('req-fail', 'Not saved'))).rejects.toBeInstanceOf(
      OfflineError,
    );
  });
});
