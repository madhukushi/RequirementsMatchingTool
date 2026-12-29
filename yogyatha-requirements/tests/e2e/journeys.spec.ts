import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test';
import { target } from './target';

/**
 * The five main journeys of docs/06 Phase 11, done only through the screens, plus the brochure of a builder.
 * The other files in this folder look at each screen more closely.
 */
let dataDir: string;
let app: ElectronApplication | null = null;

test.beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'yogyatha-e2e-journey-'));
});
test.afterEach(async () => {
  await app?.close().catch(() => undefined);
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

async function launch(): Promise<Page> {
  app = await electron.launch({ ...target, env: { ...process.env, YOGYATHA_USER_DATA: dataDir } });
  const win = await app.firstWindow();
  await expect(win.getByRole('status').filter({ hasText: 'Shared database up to date' })).toBeVisible();
  return win;
}

async function becomeAdmin(win: Page) {
  await win.evaluate(() => window.api.session.switchDemoUser('u-admin'));
  await win.reload();
  await expect(win.getByRole('link', { name: 'Form settings' })).toBeVisible();
}

const openRecord = async (win: Page, name: string) => {
  await win.getByRole('link', { name: 'Requirements' }).click();
  await win.getByRole('button', { name: `View ${name}` }).click();
  await expect(win.getByRole('heading', { level: 1, name })).toBeVisible();
};

test('1. create a buyer, with the keyboard only', async () => {
  const win = await launch();
  const keys = win.keyboard;
  await win.getByRole('button', { name: 'New requirement' }).focus();
  await keys.press('Enter');
  await expect(win.getByRole('combobox', { name: 'Location' })).toBeFocused();
  await keys.type('Vela');
  await expect(win.getByRole('listbox').getByRole('option').first()).toContainText('Velachery, Chennai');
  await keys.press('Enter');
  await expect(win.getByRole('combobox', { name: 'Location' })).toHaveValue('Velachery, Chennai');

  /** Presses Tab until the named control has the focus. */
  const tabTo = async (label: string) => {
    for (let i = 0; i < 30; i += 1) {
      await keys.press('Tab');
      const at = await win.evaluate(() => {
        const el = document.activeElement;
        return el?.getAttribute('aria-label') ?? el?.textContent?.trim();
      });
      if (at === label) return;
    }
    throw new Error(`Tab never reached ${label}`);
  };
  await tabTo('Contact');
  await keys.type('9840000999');
  await tabTo('Property type');
  await keys.type('Apart');
  await tabTo('Budget');
  await keys.type('90L to 1.1cr');

  // Ctrl+S runs Save: the record stays on this PC, with nothing shared.
  await keys.press('Control+s');
  await expect(win.getByText('Draft on this PC')).toBeVisible();
  await expect(win.getByRole('textbox', { name: 'Budget' })).toHaveValue(/90/);

  // Save changes says what is missing and goes to it.
  await win.getByRole('button', { name: 'Save changes' }).focus();
  await keys.press('Enter');
  await expect(win.getByText('Check the fields marked in red.')).toBeVisible();
  await expect(win.getByRole('textbox', { name: 'Name' })).toBeFocused();
  await keys.type('Rajesh Kumar');
  await win.getByRole('button', { name: 'Save changes' }).focus();
  await keys.press('Enter');
  await expect(win.getByText(/Saved\. It is shared with the team/)).toBeVisible();
  await expect(win.getByText(/Requirement YR-0153/)).toBeVisible();

  await win.getByRole('link', { name: 'Requirements' }).click();
  await expect(win.getByRole('row', { name: /Rajesh Kumar/ })).toBeVisible();
  await expect(win.getByText('31 records in the shared database')).toBeVisible();
});

test('2. edit a requirement and add, change and delete a call note', async () => {
  let win = await launch();
  await openRecord(win, 'Karthik Raman');
  await win.getByRole('textbox', { name: 'Budget' }).fill('1cr to 1.2cr');
  await win.getByRole('combobox', { name: 'Stage' }).selectOption({ label: 'Negotiation' });
  await win.getByRole('button', { name: 'Save changes' }).click();
  await expect(win.getByText(/Saved\. It is shared with the team/)).toBeVisible();

  const notes = win.getByRole('region', { name: 'Call notes' });
  await expect(notes.getByRole('listitem')).toHaveCount(3);
  await notes.getByPlaceholder('Type what was said on the call').fill('Will visit on Sunday');
  await notes.getByRole('button', { name: 'Add note' }).click();
  await expect(notes.getByRole('listitem')).toHaveCount(4);
  const mine = notes.getByRole('listitem').filter({ hasText: 'Will visit on Sunday' });
  await mine.getByRole('button', { name: /^Edit/ }).click();
  await notes.getByRole('listitem').getByRole('textbox').fill('Will visit on Monday');
  await notes.getByRole('listitem').getByRole('button', { name: /^Save/ }).click();
  await expect(notes.getByText('Will visit on Monday')).toBeVisible();

  // All of it is still there after the app is closed and opened again.
  await app?.close();
  win = await launch();
  await openRecord(win, 'Karthik Raman');
  await expect(win.getByRole('textbox', { name: 'Budget' })).toHaveValue('₹1 crore to ₹1.2 crore');
  await expect(win.getByRole('combobox', { name: 'Stage' }).locator('option:checked')).toHaveText(
    'Negotiation',
  );
  const again = win.getByRole('region', { name: 'Call notes' });
  await expect(again.getByText('Will visit on Monday')).toBeVisible();
  await expect(again.getByText('Will visit on Sunday')).toHaveCount(0);

  await again
    .getByRole('listitem')
    .filter({ hasText: 'Will visit on Monday' })
    .getByRole('button', { name: /^Delete/ })
    .click();
  await win
    .getByRole('dialog')
    .getByRole('button', { name: /^Delete/ })
    .click();
  await expect(again.getByRole('listitem')).toHaveCount(3);
});

test('3. delete a requirement, and an admin restores it with its notes', async () => {
  const win = await launch();
  await openRecord(win, 'Karthik Raman');
  await win.getByRole('button', { name: 'Delete', exact: true }).click();
  await win.getByRole('dialog').getByRole('button', { name: 'Delete requirement' }).click();
  await expect(win.getByText('29 records in the shared database')).toBeVisible();

  await becomeAdmin(win);
  await win.getByRole('button', { name: /^Deleted \(1\)/ }).click();
  await win.getByRole('button', { name: /Restore Karthik Raman/ }).click();
  await win.keyboard.press('Escape');
  await expect(win.getByText('30 records in the shared database')).toBeVisible();
  await openRecord(win, 'Karthik Raman');
  await expect(win.getByRole('region', { name: 'Call notes' }).getByRole('listitem')).toHaveCount(3);
});

test('4. an admin adds a field and publishes it, and staff fill it in', async () => {
  const win = await launch();
  await becomeAdmin(win);
  await win.getByRole('link', { name: 'Form settings' }).click();
  await win.getByRole('button', { name: 'Add a field' }).click();
  const dialog = win.getByRole('dialog', { name: 'Add a field to the Buyer form' });
  await dialog.getByRole('radio', { name: /^Short text/ }).click();
  await dialog.getByRole('textbox', { name: 'Label on the form' }).fill('Loan bank');
  await dialog.getByRole('button', { name: 'Add field' }).click();
  await win.getByRole('button', { name: 'Publish changes' }).click();
  await expect(win.getByText('Published. The team sees the new form now.')).toBeVisible();

  await win.evaluate(() => window.api.session.switchDemoUser('u-priya'));
  await win.reload();
  await expect(win.getByRole('link', { name: 'Form settings' })).toHaveCount(0);
  await openRecord(win, 'Karthik Raman');
  await win.getByRole('textbox', { name: 'Loan bank' }).fill('Indian Bank');
  await win.getByRole('button', { name: 'Save changes' }).click();
  await expect(win.getByText(/Saved\. It is shared with the team/)).toBeVisible();
  await openRecord(win, 'Karthik Raman');
  await expect(win.getByRole('textbox', { name: 'Loan bank' })).toHaveValue('Indian Bank');
});

test('5. ask AI about a customer from any screen, and open the record from the answer', async () => {
  const win = await launch();
  await win.getByRole('link', { name: 'Workflow' }).click();
  await win.keyboard.press('Control+k');
  await win.keyboard.type('What did Karthik Raman say on the last call?');
  await win.keyboard.press('Enter');
  await expect(win.getByRole('heading', { level: 1, name: 'Ask AI' })).toBeVisible();
  // No AI runs on a test computer, so this is the answer staff get without one: the records, and a plain message.
  await expect(win.getByText('AI is not available. Showing keyword results.')).toBeVisible();
  await expect(win.getByRole('table', { name: 'Results' }).getByText('Karthik Raman')).toBeVisible();
  await win.getByRole('button', { name: 'Open Karthik Raman' }).click();
  await expect(win.getByRole('heading', { level: 1, name: 'Karthik Raman' })).toBeVisible();
});

test('a builder’s brochure: add, open, replace, and it survives a restart', async () => {
  const first = join(dataDir, 'Price list.pdf');
  const second = join(dataDir, 'New prices.xlsx');
  const wrong = join(dataDir, 'Notes.txt');
  writeFileSync(first, '%PDF-1.4 first');
  writeFileSync(second, 'PK\u0003\u0004second');
  writeFileSync(wrong, 'text');

  let win = await launch();
  const choose = (path: string) =>
    app?.evaluate(({ dialog }, p) => {
      dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [p] });
    }, path);
  const watchOpen = () =>
    app?.evaluate(({ shell }) => {
      const g = globalThis as unknown as { opened: string[] };
      g.opened = [];
      shell.openPath = (p) => {
        g.opened.push(p);
        return Promise.resolve('');
      };
    });
  const opened = async () =>
    (await app?.evaluate(() => (globalThis as unknown as { opened: string[] }).opened)) ?? [];

  await win.getByRole('button', { name: 'New requirement' }).click();
  await win.getByRole('radio', { name: 'Builder' }).click();
  await win.getByRole('combobox', { name: 'Builder' }).fill('Test Homes');
  await win.getByRole('textbox', { name: 'Project' }).fill('Lake Side');
  await win.getByRole('combobox', { name: 'Location' }).fill('Velachery');
  await win.getByRole('textbox', { name: 'Contact', exact: true }).fill('98400 00777');

  // A dropdown that was forgotten says so and takes the focus.
  await win.getByRole('button', { name: 'Save changes' }).click();
  const property = win.getByRole('combobox', { name: 'Property type' });
  await expect(property).toBeFocused();
  await expect(property).toHaveAttribute('aria-invalid', 'true');
  await property.selectOption('apartment');

  await choose(wrong);
  await win.getByRole('button', { name: 'Add file: Brochure' }).click();
  await expect(win.getByText('Only PDF, Word, Excel and PowerPoint files can be added.')).toBeVisible();
  await choose(first);
  await win.getByRole('button', { name: 'Add file: Brochure' }).click();
  await expect(win.getByText('Price list.pdf')).toBeVisible();
  await win.getByRole('button', { name: 'Save changes' }).click();
  await expect(win.getByText(/Saved\. It is shared with the team/)).toBeVisible();
  await expect(win.getByRole('status').filter({ hasText: 'Shared database up to date' })).toBeVisible();

  await app?.close();
  win = await launch();
  await openRecord(win, 'Test Homes');
  await win.screenshot({ path: '.shots/1C-brochure.png' });
  await watchOpen();
  await win.getByRole('button', { name: 'View: Brochure' }).click();
  await expect.poll(async () => (await opened()).map((p) => basename(p))).toEqual(['Price list.pdf']);
  expect(readFileSync((await opened())[0] ?? '', 'utf8')).toBe('%PDF-1.4 first');

  await choose(second);
  await win.getByRole('button', { name: 'Replace: Brochure' }).click();
  await expect(win.getByText('New prices.xlsx')).toBeVisible();
  await win.getByRole('button', { name: 'Save changes' }).click();
  await expect(win.getByText(/Saved\. It is shared with the team/)).toBeVisible();
  await openRecord(win, 'Test Homes');
  await expect(win.getByText('New prices.xlsx')).toBeVisible();
  await expect(win.getByText('Price list.pdf')).toHaveCount(0);
});
