import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test';
import { startFakeGoogle } from './fakeGoogleServer';

const dirs: string[] = [];
const apps: ElectronApplication[] = [];
test.afterEach(async () => {
  for (const app of apps.splice(0)) await app.close().catch(() => undefined);
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

/** One computer: its own data folder, its own Google sign-in, the shared fake Google. */
async function computer(googleUrl: string, email: string, name: string, dir?: string) {
  const dataDir = dir ?? mkdtempSync(join(tmpdir(), 'yogyatha-g2-'));
  if (!dir) dirs.push(dataDir);
  const app = await electron.launch({
    args: ['.'],
    env: {
      ...process.env,
      YOGYATHA_USER_DATA: dataDir,
      YOGYATHA_STORAGE: 'google',
      YOGYATHA_TEST_GOOGLE_URL: googleUrl,
      YOGYATHA_TEST_GOOGLE_EMAIL: email,
      YOGYATHA_COMPUTER_NAME: name,
    },
  });
  apps.push(app);
  const win = await app.firstWindow();
  return { app, win, dataDir };
}

const buyer = (name: string, contact: string) => ({
  values: {
    party: 'buyer',
    name,
    locationText: 'Velachery',
    contact,
    stage: 'new',
    handledBy: 'u-x',
    data: {},
  },
});

async function me(win: Page) {
  const s = await win.evaluate(() => window.api.session.current());
  if (!s.ok || !s.data) throw new Error('not signed in');
  return s.data;
}

async function save(win: Page, values: Record<string, unknown>) {
  return win.evaluate(async (v) => {
    const r = await window.api.requirements.saveChanges(v as never);
    if (!r.ok) throw new Error(r.message);
    return r.data;
  }, values);
}

const names = (win: Page) =>
  win.evaluate(async () => {
    const r = await window.api.requirements.list();
    return r.ok ? r.data.map((x) => x.name) : [];
  });

async function syncNow(win: Page) {
  await win.evaluate(() => window.api.sync.syncNow());
}

test('the wizard makes a Sheet, a second computer joins it, and they share records, conflicts and offline work', async () => {
  test.setTimeout(150_000);
  const google = await startFakeGoogle();
  try {
    // ---- computer 1: the owner signs in and makes the Sheet ----
    const a = await computer(google.url, 'owner@example.com', 'Office PC');
    await expect(a.win.getByRole('heading', { name: 'Sign in with Google' })).toBeVisible();
    await a.win.getByRole('button', { name: 'Sign in with Google' }).click();
    await expect(a.win.getByRole('heading', { name: 'Choose the shared Sheet' })).toBeVisible();
    await expect(a.win.getByText('Signed in as owner@example.com')).toBeVisible();
    await a.win.getByRole('button', { name: 'Make the Sheet' }).click();
    await expect(a.win.getByRole('status').filter({ hasText: 'Shared database up to date' })).toBeVisible({
      timeout: 30_000,
    });
    expect(await me(a.win)).toMatchObject({ role: 'admin', demo: false });
    await expect(a.win.getByText('Demo mode')).toHaveCount(0);

    const bookId = [...google.fake.books.keys()][0] ?? '';
    expect(google.fake.table(bookId, 'Users')).toHaveLength(1);

    // The admin adds Priya on the Users tab, as the real admin would in the browser.
    google.fake.appendRow(bookId, 'Users', {
      id: 'u-priya-real',
      version: 1,
      createdAt: '2026-12-22T09:00:00.000Z',
      updatedAt: new Date().toISOString(),
      updatedBy: 'x',
      name: 'Priya S',
      team: 'Sales team',
      role: 'staff',
      email: 'priya@example.com',
      active: true,
    });

    // ---- computer 2: Priya signs in and connects with the link ----
    const b = await computer(google.url, 'priya@example.com', 'Priya PC');
    await b.win.getByRole('button', { name: 'Sign in with Google' }).click();
    await expect(b.win.getByRole('heading', { name: 'Choose the shared Sheet' })).toBeVisible();
    await b.win
      .getByRole('textbox', { name: 'Link to the Sheet' })
      .fill(`https://docs.google.com/spreadsheets/d/${bookId}/edit`);
    await b.win.getByRole('button', { name: 'Connect' }).click();
    await expect(b.win.getByRole('status').filter({ hasText: 'Shared database up to date' })).toBeVisible({
      timeout: 30_000,
    });
    expect(await me(b.win)).toMatchObject({ role: 'staff', demo: false });

    // Staff cannot reach the admin screens, even through the bridge.
    const forbidden = await b.win.evaluate(() => window.api.forms.adminAll());
    expect(forbidden.ok).toBe(false);

    // ---- a record made on one computer shows on the other ----
    await save(a.win, buyer('Shared Sam', '98400 11111'));
    await syncNow(a.win);
    await syncNow(b.win);
    expect(await names(b.win)).toContain('Shared Sam');
    const sheetRows = google.fake.table(bookId, 'Requirements');
    expect(sheetRows.find((r) => r['name'] === 'Shared Sam')?.['number']).toBe('YR-0001');

    // Both computers appear on the Files and sync screen.
    await b.win.getByRole('link', { name: 'Files and sync' }).click();
    const table = b.win.getByRole('table', { name: 'Computers with this app' });
    await expect(table.getByText('Office PC')).toBeVisible({ timeout: 20_000 });
    await expect(b.win.getByText(/Connected as priya@example.com/)).toBeVisible();
    await b.win.getByRole('button', { name: 'Test connection' }).click();
    await expect(b.win.getByText(/Connected\. The shared database answered\./)).toBeVisible();

    // ---- the same record edited on both: the conflict dialog opens ----
    const rec = (await b.win.evaluate(async () => {
      const r = await window.api.requirements.list();
      return r.ok ? r.data.find((x) => x.name === 'Shared Sam')?.id : undefined;
    })) as string;
    await save(a.win, { id: rec, ...buyer('Sam from the office', '98400 11111') });
    await expect
      .poll(() => google.fake.table(bookId, 'Requirements').find((r) => r['id'] === rec)?.['name'])
      .toBe('Sam from the office');
    await save(b.win, { id: rec, ...buyer('Sam from Priya', '98400 11111') });
    await b.win.getByRole('button', { name: /Sync problem, tap for details/ }).click();
    const dialog = b.win.getByRole('dialog', { name: 'Someone else changed this record' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('cell', { name: 'Sam from Priya' })).toBeVisible();
    await expect(dialog.getByRole('cell', { name: 'Sam from the office' })).toBeVisible();
    await dialog.getByRole('button', { name: 'Keep mine' }).click();
    await expect(b.win.getByRole('status').filter({ hasText: 'Shared database up to date' })).toBeVisible({
      timeout: 20_000,
    });
    await expect
      .poll(() => google.fake.table(bookId, 'Requirements').find((r) => r['id'] === rec)?.['name'])
      .toBe('Sam from Priya');

    // ---- offline: work continues, then catches up ----
    google.fake.offline = true;
    await save(b.win, buyer('Written offline', '98400 22222'));
    await syncNow(b.win);
    await expect(b.win.getByRole('banner').getByRole('status')).toContainText(
      /Offline, \d+ changes? waiting/,
    );
    expect(await names(b.win)).toContain('Written offline');
    google.fake.offline = false;
    await syncNow(b.win);
    await expect(b.win.getByRole('banner').getByRole('status')).toContainText('Shared database up to date');
    await syncNow(a.win);
    expect(await names(a.win)).toContain('Written offline');

    // ---- restart: the saved sign-in opens the app without asking again ----
    await a.app.close();
    apps.splice(apps.indexOf(a.app), 1);
    const again = await computer(google.url, 'owner@example.com', 'Office PC', a.dataDir);
    await expect(again.win.getByRole('status').filter({ hasText: /Shared database|Offline/ })).toBeVisible({
      timeout: 30_000,
    });
    expect(await me(again.win)).toMatchObject({ role: 'admin' });
    expect(await names(again.win)).toContain('Written offline');
  } finally {
    await google.close();
  }
});

test('a person who is not on the Users tab sees the no-access screen, and a sign-in that expired asks to sign in again', async () => {
  test.setTimeout(90_000);
  const google = await startFakeGoogle();
  try {
    const owner = await computer(google.url, 'owner@example.com', 'Office PC');
    await owner.win.getByRole('button', { name: 'Sign in with Google' }).click();
    await owner.win.getByRole('button', { name: 'Make the Sheet' }).click();
    await expect(owner.win.getByRole('status').filter({ hasText: 'Shared database up to date' })).toBeVisible(
      {
        timeout: 30_000,
      },
    );
    const bookId = [...google.fake.books.keys()][0] ?? '';

    const stranger = await computer(google.url, 'stranger@example.com', 'Other PC');
    await stranger.win.getByRole('button', { name: 'Sign in with Google' }).click();
    await stranger.win.getByRole('textbox', { name: 'Link to the Sheet' }).fill(bookId);
    await stranger.win.getByRole('button', { name: 'Connect' }).click();
    await expect(stranger.win.getByRole('heading', { name: 'You do not have access yet' })).toBeVisible({
      timeout: 30_000,
    });
    await expect(stranger.win.getByText(/stranger@example.com is not on the Users list/)).toBeVisible();
    // The data service never started for this person.
    const blocked = await stranger.win.evaluate(() =>
      window.api.requirements.list().then(
        () => 'answered',
        () => 'refused',
      ),
    );
    expect(blocked).toBe('refused');

    // The owner's sign-in stops working (an expired Testing-mode token).
    google.fake.expireAccessTokens();
    google.fake.revokeRefreshTokens();
    await owner.win.evaluate(() => window.api.sync.syncNow());
    await expect(owner.win.getByRole('heading', { name: 'Sign in again' })).toBeVisible({ timeout: 20_000 });
    await expect(owner.win.getByText(/safe on this computer/)).toBeVisible();
    await owner.win.getByRole('button', { name: 'Sign in with Google' }).click();
    await expect(owner.win.getByRole('status').filter({ hasText: 'Shared database' })).toBeVisible({
      timeout: 30_000,
    });
    expect(await me(owner.win)).toMatchObject({ role: 'admin' });
  } finally {
    await google.close();
  }
});
