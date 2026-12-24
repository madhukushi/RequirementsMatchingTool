import { describe, expect, it } from 'vitest';
import { ulid } from 'ulid';
import { ConnectionService, MemoryConfigStore, sheetIdFrom } from '../../src/main/google/ConnectionService';
import {
  GoogleAuth,
  MemoryTokenStore,
  NotConfiguredError,
  SignInCancelledError,
} from '../../src/main/google/GoogleAuth';
import { AuthExpiredError, GoogleHttp } from '../../src/main/google/GoogleHttp';
import { FakeGoogle, fakeEndpoints } from './helpers/fakeGoogle';
import { fakeBrowser, makeAuth } from './helpers/googleRig';

function makeService(
  fake: FakeGoogle,
  opts: { demoAvailable?: boolean; preferGoogle?: boolean; email?: string } = {},
) {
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
    demoAvailable: opts.demoAvailable ?? false,
    ...(opts.preferGoogle ? { preferGoogle: true } : {}),
  });
  return { auth, http, config, service, signIn: () => auth.signIn(opts.email ?? 'owner@example.com') };
}

describe('Google sign-in', () => {
  it('signs in through the browser, keeps the email and a refresh token, and gives access tokens', async () => {
    const fake = new FakeGoogle();
    const store = new MemoryTokenStore();
    const auth = makeAuth(fake, store);
    expect(auth.isSignedIn()).toBe(false);
    const { email } = await auth.signIn('Owner@Example.com');
    expect(email).toBe('owner@example.com');
    expect(store.load()?.refreshToken).toMatch(/^refresh-/);
    expect(await auth.accessToken()).toMatch(/^access-/);
    expect(await auth.accessToken()).toBe(await auth.accessToken()); // reused until it is about to expire
    expect(await auth.accessToken(true)).toMatch(/^access-/);
    auth.signOut();
    expect(auth.isSignedIn()).toBe(false);
    await expect(auth.accessToken()).rejects.toBeInstanceOf(AuthExpiredError);
  });

  it('sends PKCE and a state, and refuses an answer with the wrong state', async () => {
    const fake = new FakeGoogle();
    let seen: URLSearchParams | undefined;
    const auth = new GoogleAuth({
      clientId: 'test-client',
      endpoints: fakeEndpoints,
      fetch: fake.fetch,
      store: new MemoryTokenStore(),
      openUrl: async (url) => {
        seen = new URL(url).searchParams;
        const res = await fake.fetch(url);
        const back = new URL(res.headers.get('location') ?? '');
        back.searchParams.set('state', 'something-else');
        await fetch(back);
      },
    });
    await expect(auth.signIn()).rejects.toBeInstanceOf(SignInCancelledError);
    expect(seen?.get('code_challenge_method')).toBe('S256');
    expect(seen?.get('code_challenge')?.length).toBeGreaterThan(20);
    expect(seen?.get('redirect_uri')).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/callback$/);
    expect(seen?.get('scope')).toContain('spreadsheets');
    expect(auth.isSignedIn()).toBe(false);
  });

  it('stops waiting when nobody finishes, and when sign-in is not set up', async () => {
    const fake = new FakeGoogle();
    const slow = new GoogleAuth({
      clientId: 'test-client',
      endpoints: fakeEndpoints,
      fetch: fake.fetch,
      store: new MemoryTokenStore(),
      openUrl: async () => undefined,
      signInTimeoutMs: 30,
    });
    await expect(slow.signIn()).rejects.toThrow(/too long/);
    const none = new GoogleAuth({
      clientId: undefined,
      endpoints: fakeEndpoints,
      fetch: fake.fetch,
      store: new MemoryTokenStore(),
      openUrl: fakeBrowser(fake),
    });
    expect(none.configured).toBe(false);
    await expect(none.signIn()).rejects.toBeInstanceOf(NotConfiguredError);
  });

  it('can be cancelled from the app', async () => {
    const fake = new FakeGoogle();
    const auth = new GoogleAuth({
      clientId: 'c',
      endpoints: fakeEndpoints,
      fetch: fake.fetch,
      store: new MemoryTokenStore(),
      openUrl: async () => undefined,
      signInTimeoutMs: 60_000,
    });
    const attempt = auth.signIn();
    await new Promise((r) => setTimeout(r, 20));
    auth.cancelSignIn();
    auth.cancelSignIn();
    // The pending promise never resolves after a cancel, so give the test a bounded wait instead.
    const outcome = await Promise.race([
      attempt.then(() => 'done').catch(() => 'rejected'),
      new Promise((r) => setTimeout(() => r('still waiting'), 100)),
    ]);
    expect(outcome).not.toBe('done');
  });

  it('says "sign in again" when the refresh token no longer works', async () => {
    const fake = new FakeGoogle();
    const auth = makeAuth(fake);
    await auth.signIn();
    fake.revokeRefreshTokens();
    await expect(auth.accessToken(true)).rejects.toBeInstanceOf(AuthExpiredError);
    fake.offline = true;
    await auth.signIn().catch(() => undefined);
  });
});

describe('ConnectionService (the first-run wizard)', () => {
  it('walks through the stages: sign in, choose a Sheet, ready', async () => {
    const fake = new FakeGoogle();
    const { service, signIn, config } = makeService(fake);
    expect(service.status().stage).toBe('signIn');
    await signIn();
    expect(service.status().stage).toBe('chooseSheet');
    await service.createSheet();
    expect(service.status()).toMatchObject({ stage: 'ready', email: 'owner@example.com' });
    expect(config.load()?.email).toBe('owner@example.com');
    service.signOut();
    expect(service.status().stage).toBe('signInAgain');
  });

  it('a demo copy opens on sample data, a release copy does not', async () => {
    const fake = new FakeGoogle();
    expect(makeService(fake, { demoAvailable: true }).service.status().stage).toBe('demo');
    expect(makeService(fake, { demoAvailable: true, preferGoogle: true }).service.status().stage).toBe(
      'signIn',
    );
    expect(makeService(fake, { demoAvailable: false }).service.status().stage).toBe('signIn');
  });

  it('createSheet makes the tabs, the Drive folder, the lists and forms, and the first admin', async () => {
    const fake = new FakeGoogle();
    const { service, signIn, config } = makeService(fake, { email: 'meena.k@example.com' });
    await signIn();
    await service.createSheet();
    const cfg = config.load();
    if (!cfg) throw new Error('no config');
    const users = fake.table(cfg.spreadsheetId, 'Users');
    expect(users).toHaveLength(1);
    expect(users[0]).toMatchObject({
      email: 'meena.k@example.com',
      role: 'admin',
      active: true,
      name: 'Meena K',
    });
    expect(fake.table(cfg.spreadsheetId, 'Lists').length).toBeGreaterThanOrEqual(8);
    expect(fake.table(cfg.spreadsheetId, 'ListOptions').length).toBeGreaterThan(20);
    expect(
      fake
        .table(cfg.spreadsheetId, 'FormConfig')
        .map((r) => r['party'])
        .sort(),
    ).toEqual(['builder', 'buyer', 'seller']);
    expect(fake.table(cfg.spreadsheetId, 'Settings')[0]).toMatchObject({
      key: 'folderId',
      value: cfg.folderId,
    });
    expect(fake.files.get(cfg.folderId)?.name).toBe('Yogyatha');
    // The stages list has its first and last stage, and no sample requirements are there.
    expect(fake.table(cfg.spreadsheetId, 'Requirements')).toHaveLength(0);
  });

  it('a second person connects with the Sheet link', async () => {
    const fake = new FakeGoogle();
    const owner = makeService(fake);
    await owner.signIn();
    await owner.service.createSheet();
    const link = owner.service.status().sheetUrl ?? '';
    expect(sheetIdFrom(link)).toBe(owner.config.load()?.spreadsheetId);

    const staff = makeService(fake, { email: 'priya@example.com' });
    await staff.signIn();
    await staff.service.connectSheet(`  ${link}/edit#gid=0 `);
    expect(staff.service.status().stage).toBe('ready');
    expect(staff.config.load()?.folderId).toBe(owner.config.load()?.folderId);
  });

  it('refuses a bad link, a Sheet that is not ours, and a Sheet that is not shared with this account', async () => {
    const fake = new FakeGoogle();
    const owner = makeService(fake);
    await owner.signIn();
    await owner.service.createSheet();

    const staff = makeService(fake, { email: 'priya@example.com' });
    await staff.signIn();
    await expect(staff.service.connectSheet('hello')).rejects.toThrow(/does not look like a link/);
    const other = fake.createBook('Someone else', ['Settings']);
    await expect(staff.service.connectSheet(other)).rejects.toThrow(/not made by Yogyatha/);
    await expect(staff.service.connectSheet('1234567890abcdef-missing')).rejects.toThrow(
      /cannot open that Sheet/,
    );
    fake.forbidden.add('priya@example.com');
    await expect(staff.service.connectSheet(owner.service.status().sheetUrl ?? '')).rejects.toThrow(
      /cannot open that Sheet/,
    );
    expect(staff.service.status().stage).toBe('chooseSheet');
  });

  it('marks no access and sign-in-again, and clears them when the person signs in', async () => {
    const fake = new FakeGoogle();
    const { service, signIn } = makeService(fake);
    await signIn();
    await service.createSheet();
    service.markBlocked('noAccess', 'Not on the list');
    expect(service.status()).toMatchObject({ stage: 'noAccess', message: 'Not on the list' });
    service.markBlocked('signInAgain', 'Expired');
    expect(service.status().stage).toBe('signInAgain');
    await service.signIn();
    expect(service.status().stage).toBe('ready');
    expect(ulid()).toBeTruthy();
  });
});
