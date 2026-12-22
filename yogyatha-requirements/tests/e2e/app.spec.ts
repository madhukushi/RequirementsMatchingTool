import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, expect, _electron as electron, type ElectronApplication } from '@playwright/test';

let dataDir: string;
const apps: ElectronApplication[] = [];

test.beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'yogyatha-e2e-'));
});
test.afterEach(async () => {
  for (const app of apps.splice(0)) await app.close().catch(() => undefined);
  rmSync(dataDir, { recursive: true, force: true });
});

/** Starts the built app with its own empty data folder. */
async function launch() {
  const app = await electron.launch({ args: ['.'], env: { ...process.env, YOGYATHA_USER_DATA: dataDir } });
  apps.push(app);
  const win = await app.firstWindow();
  await expect(win.getByRole('status').filter({ hasText: 'Shared database up to date' })).toBeVisible();
  return { app, win };
}

const buyer = {
  party: 'buyer',
  name: 'Rajesh Kumar',
  locationText: 'Velachery',
  contact: '98400 00999',
  stage: 'new',
  handledBy: 'u-priya',
  data: { propertyType: 'apartment' },
} as const;

test('shell loads, navigates, and staff cannot open admin screens', async () => {
  const { win } = await launch();
  await expect(win.getByRole('link', { name: 'Requirements' })).toHaveAttribute('aria-current', 'page');
  await win.getByRole('link', { name: 'Workflow' }).click();
  await expect(win.getByRole('heading', { name: 'Workflow' })).toBeVisible();

  await win.evaluate(() => (window.location.hash = '#/admin/form-settings'));
  await expect(win.getByRole('link', { name: 'Requirements' })).toHaveAttribute('aria-current', 'page');

  // The renderer has no Node access.
  expect(await win.evaluate(() => typeof (window as unknown as { require?: unknown }).require)).toBe(
    'undefined',
  );
});

test('demo mode loads 30 sample requirements for Priya (staff)', async () => {
  const { win } = await launch();
  const session = await win.evaluate(() => window.api.session.current());
  expect(session.ok && session.data).toMatchObject({ role: 'staff', demo: true });
  const list = await win.evaluate(() => window.api.requirements.list());
  expect(list.ok && list.data).toHaveLength(30);
  // The title bar shows the real sync state.
  await expect(win.getByRole('status')).toContainText('Shared database up to date');
});

test('main journey: Save keeps a draft, Save changes shares the record, and both survive a restart', async () => {
  const first = await launch();

  // Save (draft): nothing reaches the shared database.
  const draft = await first.win.evaluate(() =>
    window.api.requirements.saveDraft({ values: { name: 'Half typed', contact: '98400' } }),
  );
  expect(draft.ok).toBe(true);
  const draftId = draft.ok ? draft.data.id : '';
  expect((await first.win.evaluate(() => window.api.requirements.list())).ok).toBe(true);

  // Save changes: a short number is refused with the message from the design.
  const bad = await first.win.evaluate(
    (v) => window.api.requirements.saveChanges({ values: { ...v, contact: '90030 001' } }),
    buyer,
  );
  expect(bad).toEqual({
    ok: false,
    code: 'VALIDATION',
    message: 'This number has only 8 digits. A mobile number needs 10.',
  });

  // Save changes: the record is saved and shared. It gets a real number once the sync finishes.
  const saved = await first.win.evaluate((v) => window.api.requirements.saveChanges({ values: v }), buyer);
  expect(saved.ok && saved.data.number).toMatch(/^YR-new-/);
  const id = saved.ok ? saved.data.id : '';
  await expect
    .poll(async () => {
      const r = await first.win.evaluate((x) => window.api.requirements.get(x), id);
      return r.ok ? r.data.requirement?.number : null;
    })
    .toBe('YR-0153');
  const total = await first.win.evaluate(() => window.api.requirements.list());
  expect(total.ok && total.data).toHaveLength(31);

  // Restart the app on the same data folder.
  await first.app.close();
  apps.length = 0;
  const second = await launch();
  const list = await second.win.evaluate(() => window.api.requirements.list());
  expect(list.ok && list.data).toHaveLength(31);
  const reopened = await second.win.evaluate((x) => window.api.requirements.get(x), draftId);
  expect(reopened.ok && reopened.data.draft?.values).toMatchObject({ name: 'Half typed' });
});

test('staff cannot reach admin calls through the bridge', async () => {
  const { win } = await launch();
  const calls = await win.evaluate(async () => {
    const form = await window.api.forms.get('buyer');
    return {
      getAdmin: await window.api.forms.getAdmin('buyer'),
      publish: await window.api.forms.publish('buyer'),
      listDeleted: await window.api.requirements.listDeleted(),
      purge: await window.api.requirements.purgeExpired(),
      form: form.ok,
    };
  });
  expect(calls.form).toBe(true);
  for (const result of [calls.getAdmin, calls.publish, calls.listDeleted, calls.purge]) {
    expect(result).toMatchObject({ ok: false, code: 'FORBIDDEN' });
  }
});

test('the bridge rejects values of the wrong shape', async () => {
  const { win } = await launch();
  const res = await win.evaluate(() => window.api.requirements.get(42 as unknown as string));
  expect(res).toMatchObject({ ok: false, code: 'VALIDATION' });
});
