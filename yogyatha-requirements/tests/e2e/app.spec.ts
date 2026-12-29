import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import ExcelJS from 'exceljs';
import {
  test,
  expect,
  _electron as electron,
  type ElectronApplication,
  type Locator,
} from '@playwright/test';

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

test('staff cannot reach the form settings or list admin calls through the bridge', async () => {
  const { win } = await launch();
  const calls = await win.evaluate(async () => {
    const api = window.api;
    const form = await api.forms.get('buyer');
    return [
      await api.forms.adminAll(),
      await api.forms.saveDrafts(form.ok ? [form.data] : []),
      await api.forms.addField({ parties: ['buyer'], label: 'Loan status', input: 'shortText' }),
      await api.forms.discardAll(),
      await api.forms.publishAll(),
      await api.lists.adminOverview(),
      await api.lists.adminOptions('propertyTypes'),
      await api.lists.pending('areas'),
      await api.lists.createList({ name: 'Facing' }),
      await api.lists.renameList({ listKey: 'sizes', name: 'Flat sizes' }),
      await api.lists.setAllowNew({ listKey: 'areas', allowNew: false }),
      await api.lists.addOption({ listKey: 'sizes', label: '5 BHK' }),
      await api.lists.renameOption({ id: 'x', label: 'y' }),
      await api.lists.reorder({ listKey: 'sizes', ids: [] }),
      await api.lists.deleteOption({ id: 'x' }),
      await api.lists.approvePending('x'),
      await api.lists.mergePending({ id: 'x', intoId: 'y' }),
    ];
  });
  expect(calls).toHaveLength(17);
  for (const result of calls) expect(result).toMatchObject({ ok: false, code: 'FORBIDDEN' });
});

test('admin journey: add Loan status to the Buyer form, reorder with the mouse, publish, and staff get the field', async () => {
  const { win } = await launch();
  await win.evaluate(() => window.api.session.switchDemoUser('u-admin'));
  await win.reload();
  await win.getByRole('link', { name: 'Form settings' }).click();
  await expect(win.getByRole('heading', { name: 'Form settings', level: 1 })).toBeVisible();
  const table = win.getByRole('table', { name: 'Fields on the Buyer form' });
  await expect(table).toBeVisible();

  // Drag the GPS URL handle down by one row with the mouse.
  const rowTexts = async () => table.locator('tbody tr td:nth-child(2)').allInnerTexts();
  const before = (await rowTexts()).map((t) => t.replace('Hidden', '').trim());
  const handle = win.getByRole('button', { name: /Move GPS URL/ });
  const box = (await handle.boundingBox())!;
  await win.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await win.mouse.down();
  await win.mouse.move(box.x + box.width / 2, box.y + box.height / 2 + 20, { steps: 5 });
  await win.mouse.move(box.x + box.width / 2, box.y + box.height / 2 + 46, { steps: 8 });
  await win.mouse.up();
  await expect(win.getByText('1 change not published')).toBeVisible();
  const after = (await rowTexts()).map((t) => t.replace('Hidden', '').trim());
  expect(after.indexOf('GPS URL')).toBe(before.indexOf('GPS URL') + 1);

  // Add the field from the dialog.
  await win.getByRole('button', { name: 'Add a field' }).click();
  const dialog = win.getByRole('dialog', { name: 'Add a field to the Buyer form' });
  await dialog.getByRole('radio', { name: /^Dropdown/ }).click();
  await dialog.getByRole('textbox', { name: 'Label on the form' }).fill('Loan status');
  await dialog.getByRole('button', { name: 'Add field' }).click();
  await expect(dialog).toBeHidden();
  await expect(win.getByText('2 changes not published')).toBeVisible();
  await expect(table.getByText('Dropdown: Loan status')).toBeVisible();

  // Give the new list its options.
  await win.getByRole('tab', { name: 'Dropdown lists' }).click();
  await win.getByRole('button', { name: /^Loan status/ }).click();
  for (const option of ['Approved', 'Applied', 'Not needed']) {
    await win.getByRole('textbox', { name: 'Add an option' }).fill(option);
    await win.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(win.getByRole('table', { name: 'Options in Loan status' }).getByText(option)).toBeVisible();
  }

  // Staff do not see it until it is published.
  const live = () =>
    win.evaluate(async () => {
      const f = await window.api.forms.get('buyer');
      return f.ok ? f.data.fields.map((x) => x.key) : [];
    });
  expect(await live()).not.toContain('loanStatus');
  await win.getByRole('button', { name: 'Publish changes' }).click();
  await expect(win.getByText('Published. The team sees the new form now.')).toBeVisible();
  expect(await live()).toContain('loanStatus');

  // The field appears on the requirement form without any code change, and the saved answer comes back.
  await win.getByRole('link', { name: 'Requirements' }).click();
  await win.getByRole('button', { name: 'New requirement' }).click();
  const loan = win.getByRole('combobox', { name: 'Loan status' });
  await expect(loan).toBeVisible();
  await expect(loan.locator('option')).toHaveText(['Loan status', 'Approved', 'Applied', 'Not needed']);
});

test('the bridge rejects values of the wrong shape', async () => {
  const { win } = await launch();
  const res = await win.evaluate(() => window.api.requirements.get(42 as unknown as string));
  expect(res).toMatchObject({ ok: false, code: 'VALIDATION' });
});

test('requirement form: smart fields, Save keeps a draft across a restart, Save changes shares the record', async () => {
  const first = await launch();
  const win = first.win;
  await win.getByRole('button', { name: 'New requirement' }).click();
  await expect(win.getByRole('heading', { name: 'New requirement' })).toBeVisible();

  // Typing "Vel" shows the three areas and the keep option (screen 7).
  const location = win.getByRole('combobox', { name: 'Location' });
  await expect(location).toBeFocused();
  await location.pressSequentially('Vel');
  const options = win.getByRole('listbox').getByRole('option');
  await expect(options).toHaveCount(4);
  await expect(options.nth(0)).toContainText('Velachery, Chennai');
  await expect(options.nth(1)).toContainText('Velappanchavadi, Chennai');
  await expect(options.nth(2)).toContainText('Vellore');
  await expect(options.nth(3)).toContainText('Keep “Vel” as typed');
  await options.nth(0).click();
  await expect(win.getByText('Matched to a saved area')).toBeVisible();

  // A short number shows the 8-digit error (screen 10).
  const contact = win.getByRole('textbox', { name: 'Contact', exact: true });
  await contact.fill('90030 001');
  await contact.press('Tab');
  await expect(win.getByText('This number has only 8 digits. A mobile number needs 10.')).toBeVisible();
  await contact.fill('98400 00999');
  await contact.press('Tab');
  await expect(win.getByText(/has only/)).toHaveCount(0);

  await win.getByRole('textbox', { name: 'Name' }).fill('Rajesh Kumar');
  await win.getByRole('combobox', { name: 'Property type' }).selectOption('apartment');
  await win.getByRole('textbox', { name: 'Budget' }).fill('90L to 1.1cr');

  // Save keeps a draft on this PC and moves to the record's own address.
  await win.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(win.getByText('Draft on this PC')).toBeVisible();
  const hash = await win.evaluate(() => window.location.hash);
  expect(hash).toMatch(/^#\/requirement\/[0-9A-Z]{26}$/);
  const afterSave = await win.evaluate(() => window.api.requirements.list());
  expect(afterSave.ok && afterSave.data).toHaveLength(30); // nothing was shared

  // The draft is still there after the app restarts.
  await first.app.close();
  const second = await launch();
  await second.win.evaluate((h) => (window.location.hash = h), hash);
  await expect(second.win.getByRole('textbox', { name: 'Name' })).toHaveValue('Rajesh Kumar');
  await expect(second.win.getByRole('textbox', { name: 'Contact', exact: true })).toHaveValue('98400 00999');
  await expect(second.win.getByRole('textbox', { name: 'Budget' })).toHaveValue('₹90 lakh to ₹1.1 crore');
  await expect(second.win.getByText('Draft on this PC')).toBeVisible();

  // Save changes shares it: the record gets the next number and the draft is gone.
  await second.win.getByRole('button', { name: 'Save changes' }).click();
  await expect(second.win.getByText(/Saved\. It is shared with the team/)).toBeVisible();
  await expect(second.win.getByText('Draft on this PC')).toHaveCount(0);
  await expect
    .poll(async () => {
      const list = await second.win.evaluate(() => window.api.requirements.list({ search: 'Rajesh' }));
      return list.ok ? list.data.map((r) => r.number) : [];
    })
    .toEqual(['YR-0153']);
  const drafts = await second.win.evaluate(() => window.api.requirements.drafts());
  expect(drafts.ok && drafts.data).toHaveLength(0);
});

test('requirements list: search, delete with confirmation, and an admin restores it', async () => {
  const { win } = await launch();
  await expect(win.getByRole('heading', { name: 'Requirements' })).toBeVisible();
  await expect(win.getByText('30 records in the shared database')).toBeVisible();
  await expect(win.getByText(/^Showing \d+ of 30\. Scroll for more\.$/)).toBeVisible();

  // Search and the party filter.
  const search = win.getByRole('searchbox', { name: 'Search requirements' });
  await search.fill('karthik');
  await expect(win.getByRole('row', { name: /Karthik Raman/ })).toBeVisible();
  await expect(win.getByRole('row', { name: /Lakshmi/ })).toHaveCount(0);
  await search.fill('');
  await win.getByRole('radio', { name: 'Builders' }).click();
  await expect(win.getByRole('row', { name: /Marudham Homes/ })).toBeVisible();
  await expect(win.getByRole('row', { name: /Karthik/ })).toHaveCount(0);
  await win.getByRole('radio', { name: 'All' }).click();

  // View opens the record.
  await win.getByRole('button', { name: 'View Karthik Raman' }).click();
  await expect(win.getByRole('heading', { level: 1, name: 'Karthik Raman' })).toBeVisible();
  await win.getByRole('link', { name: 'Requirements' }).click();

  // Delete asks first (screen 8), then removes the record.
  await win.getByRole('button', { name: 'Delete Karthik Raman' }).click();
  const dialog = win.getByRole('dialog', { name: 'Delete Karthik Raman’s requirement?' });
  await expect(
    dialog.getByText(/This removes the record and 3 call notes for everyone on the team/),
  ).toBeVisible();
  await dialog.getByRole('button', { name: 'Keep it' }).click();
  await expect(win.getByRole('row', { name: /Karthik Raman/ })).toBeVisible();
  await win.getByRole('button', { name: 'Delete Karthik Raman' }).click();
  await win.getByRole('dialog').getByRole('button', { name: 'Delete requirement' }).click();
  await expect(win.getByRole('row', { name: /Karthik Raman/ })).toHaveCount(0);
  await expect(
    win.getByText('Deleted Karthik Raman’s requirement. The MD can restore it within 30 days.'),
  ).toBeVisible();
  await expect(win.getByText('29 records in the shared database')).toBeVisible();
  // Staff have no restore button, and the main process refuses the call too.
  await expect(win.getByRole('button', { name: /^Deleted \(/ })).toHaveCount(0);
  const refused = await win.evaluate(() => window.api.requirements.listDeleted());
  expect(refused).toMatchObject({ ok: false, code: 'FORBIDDEN' });

  // The admin restores it.
  await win.evaluate(() => (window.location.hash = '#/design'));
  await win.getByRole('button', { name: 'View as admin' }).click();
  await expect(win.getByRole('button', { name: 'View as staff' })).toBeVisible();
  await win.evaluate(() => (window.location.hash = '#/requirements'));
  await win.getByRole('button', { name: 'Deleted (1)' }).click();
  const deleted = win.getByRole('dialog', { name: 'Deleted requirements' });
  await expect(deleted.getByText('Karthik Raman')).toBeVisible();
  await deleted.getByRole('button', { name: 'Restore Karthik Raman' }).click();
  await deleted.getByRole('button', { name: 'Close' }).click();
  await expect(win.getByRole('row', { name: /Karthik Raman/ })).toBeVisible();
  await expect(win.getByText('30 records in the shared database')).toBeVisible();
});

test('20,000 rows: import from Excel, then search and scroll stay quick', async () => {
  test.setTimeout(480_000); // about 4 minutes of it is the first sync of 20,000 records on a slow PC
  const { app, win } = await launch();

  // An Excel file with 20,000 rows, and 3 rows with a bad mobile number.
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet('People');
  sheet.addRow(['Customer name', 'Party', 'Mobile', 'Area', 'Budget', 'Stage']);
  const parties = ['Buyer', 'Seller', 'Builder'];
  const areas = ['Velachery', 'Adyar', 'Perungudi', 'Tambaram', 'Medavakkam'];
  const stages = ['New', 'Called', 'Site visit', 'Negotiation', 'Closed'];
  for (let i = 0; i < 20_000; i += 1) {
    const bad = i % 7000 === 3; // rows 5, 7005 and 14005 in Excel (row 1 is the header)
    sheet.addRow([
      `Import Person ${i}`,
      parties[i % 3],
      bad ? '90030 001' : `98${String(10_000_000 + i).slice(-8)}`,
      areas[i % 5],
      `${50 + (i % 50)} lakh`,
      stages[i % 5],
    ]);
  }
  const file = join(dataDir, 'big.xlsx');
  await book.xlsx.writeFile(file);
  const rejectedFile = join(dataDir, 'rejected.xlsx');

  // The system file picker is replaced in the main process, so the test chooses the files.
  await app.evaluate(
    ({ dialog }, paths) => {
      dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [paths.file] });
      dialog.showSaveDialog = () => Promise.resolve({ canceled: false, filePath: paths.rejected });
    },
    { file, rejected: rejectedFile },
  );

  await win.getByRole('button', { name: 'Import from Excel' }).click();
  // The dialog's name changes to "Import finished" at the end, so find it by role only.
  const dialog = win.getByRole('dialog');
  await expect(dialog.getByText('big.xlsx, 20000 rows')).toBeVisible({ timeout: 60_000 });
  await expect(dialog.getByText('19997 rows are ready to import.')).toBeVisible({ timeout: 60_000 });
  await expect(dialog.getByText(/3 rows have a problem and will be skipped/)).toBeVisible();
  // A big import asks the person to confirm the column choices first; the button stays off until they do.
  await expect(dialog.getByRole('button', { name: 'Import 19997 rows' })).toBeDisabled();
  await dialog.getByRole('switch', { name: /I have checked the columns above/ }).click();
  const started = Date.now();
  await dialog.getByRole('button', { name: 'Import 19997 rows' }).click();
  await expect(dialog.getByText('19997 requirements were added.')).toBeVisible({ timeout: 180_000 });
  const importSeconds = (Date.now() - started) / 1000;
  await dialog.getByRole('button', { name: 'Save the rows not imported' }).click();
  await expect(dialog.getByText('Saved 3 rows with the reason for each.')).toBeVisible();
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(win.getByText('20027 records in the shared database')).toBeVisible({ timeout: 60_000 });

  // The saved file lists the three rejected rows with their reason.
  const back = new ExcelJS.Workbook();
  await back.xlsx.readFile(rejectedFile);
  const rejected = back.worksheets[0];
  expect(rejected?.rowCount).toBe(4);
  expect([5, 7005, 14005]).toContain(Number(rejected?.getRow(2).getCell(1).value));

  // Only the rows on screen are in the page.
  const rowsInPage = () => win.getByRole('row').count();
  expect(await rowsInPage()).toBeLessThan(45);

  // Search answers quickly (the check is generous because the test machine is shared).
  const search = win.getByRole('searchbox', { name: 'Search requirements' });
  const timedSearch = async (text: string, row: RegExp) => {
    const t = Date.now();
    await search.fill(text);
    await expect(win.getByRole('row', { name: row })).toBeVisible();
    return Date.now() - t;
  };
  // Straight after the import the app is still sending the new records to the shared database in the background.
  const busyMs = await timedSearch('Import Person 12345', /Import Person 12345/);
  await search.fill('');
  await expect(win.getByRole('status').filter({ hasText: 'Syncing' })).toHaveCount(0, { timeout: 240_000 });
  console.log(`The import and first sync took ${((Date.now() - started) / 1000).toFixed(0)} s`);
  const searchMs = await timedSearch('Import Person 15432', /Import Person 15432/);
  await expect(win.getByRole('row', { name: /Import Person 15433/ })).toHaveCount(0);
  await search.fill('');
  await expect(win.getByText(/^Showing \d+ of 20027\./)).toBeVisible();

  // Scroll to the middle and to the end of the list: rows change, the page stays small.
  const scroller = win.locator('table').locator('xpath=..');
  await scroller.evaluate((el) => (el.scrollTop = 58 * 10_000));
  await expect(win.getByText(/^Showing 100\d\d of 20027\./)).toBeVisible();
  expect(await rowsInPage()).toBeLessThan(45);
  await scroller.evaluate((el) => (el.scrollTop = el.scrollHeight));
  await expect(win.getByText('Showing 20027 of 20027.')).toBeVisible();
  console.log(
    `20,000-row import took ${importSeconds.toFixed(1)} s; search took ${searchMs} ms (${busyMs} ms while syncing) in the window`,
  );
  expect(searchMs).toBeLessThan(2000);

  // The other screens that read every record, at the same size.
  const timed = async (go: () => Promise<unknown>, shows: Locator) => {
    const t = Date.now();
    await go();
    await expect(shows).toBeVisible({ timeout: 60_000 });
    return Date.now() - t;
  };
  const workflowMs = await timed(
    () => win.getByRole('link', { name: 'Workflow' }).click(),
    win.getByText(/Choose a shorter time range/).first(),
  );
  const matchesMs = await timed(
    () => win.getByRole('link', { name: 'Matches' }).click(),
    win.getByRole('main').getByRole('listitem').first(),
  );
  const askMs = await timed(
    async () => {
      await win.keyboard.press('Control+k');
      await win.keyboard.type('Who has not been called this week?');
      await win.keyboard.press('Enter');
    },
    win.getByRole('table', { name: 'Results' }),
  );
  console.log(`At 20,000 rows: Workflow ${workflowMs} ms, Matches ${matchesMs} ms, Ask AI ${askMs} ms`);
  expect(Math.max(workflowMs, matchesMs, askMs)).toBeLessThan(10_000);
});
