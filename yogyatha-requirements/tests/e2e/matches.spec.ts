import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, expect, _electron as electron, type ElectronApplication } from '@playwright/test';

let dataDir: string;
const apps: ElectronApplication[] = [];

test.beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'yogyatha-e2e-matches-'));
});
test.afterEach(async () => {
  for (const app of apps.splice(0)) await app.close().catch(() => undefined);
  rmSync(dataDir, { recursive: true, force: true });
});

async function launch() {
  const app = await electron.launch({ args: ['.'], env: { ...process.env, YOGYATHA_USER_DATA: dataDir } });
  apps.push(app);
  const win = await app.firstWindow();
  await expect(win.getByRole('status').filter({ hasText: 'Shared database up to date' })).toBeVisible();
  return { app, win };
}

test('matches: open from the menu, see the flats, hide a wrong one (kept after a restart), plan a visit from the form strip', async () => {
  const { app, win } = await launch();

  // Menu, then choose the requirement. Nothing is typed as a path or a link.
  await win.getByRole('link', { name: 'Matches' }).click();
  await win.getByRole('textbox', { name: 'Choose a requirement' }).fill('Karthik');
  await win.getByRole('button', { name: /Karthik Raman/ }).click();

  await expect(win.getByRole('heading', { name: 'Matches for Karthik Raman' })).toBeVisible();
  await expect(win.getByRole('heading', { name: 'Marudham Homes, flat 7B' })).toBeVisible();
  await expect(win.getByRole('heading', { name: 'Marudham Homes, flat 4A' })).toBeVisible();
  await expect(win.getByRole('heading', { name: 'Thaennilam Builders, flat 5C' })).toBeVisible();
  await expect(win.getByRole('region', { name: 'What they need' })).toContainText(
    'Covered car park and lift',
  );
  await win.screenshot({ path: '.shots/4-matches.png' });

  // Open file: the file is on another computer in the sample data, and the app says so.
  await win
    .getByRole('heading', { name: 'Marudham Homes, flat 7B' })
    .locator('xpath=ancestor::li')
    .getByRole('button', { name: 'Open file' })
    .click();
  await expect(win.getByRole('alert')).toHaveText('This file is on Arun K’s PC, not on this computer.');

  // Wrong match hides the card.
  await win
    .getByRole('heading', { name: 'Marudham Homes, flat 4A' })
    .locator('xpath=ancestor::li')
    .getByRole('button', { name: 'Wrong match' })
    .click();
  await expect(win.getByRole('heading', { name: 'Marudham Homes, flat 4A' })).toHaveCount(0);

  // It stays hidden after the app is closed and opened again, and Check again does not bring it back.
  await app.close();
  const again = await launch();
  await again.win.getByRole('link', { name: 'Matches' }).click();
  await again.win.getByRole('textbox', { name: 'Choose a requirement' }).fill('Karthik');
  await again.win.getByRole('button', { name: /Karthik Raman/ }).click();
  await expect(again.win.getByRole('heading', { name: 'Marudham Homes, flat 7B' })).toBeVisible();
  await expect(again.win.getByRole('heading', { name: 'Marudham Homes, flat 4A' })).toHaveCount(0);
  await expect(again.win.getByText('1 hidden as wrong match.')).toBeVisible();
  await again.win.getByRole('button', { name: 'Check again' }).click();
  await expect(again.win.getByRole('button', { name: 'Check again' })).toBeEnabled();
  await expect(again.win.getByRole('heading', { name: 'Marudham Homes, flat 4A' })).toHaveCount(0);
  await again.win.getByRole('button', { name: 'Show again' }).click();
  await expect(again.win.getByRole('heading', { name: 'Marudham Homes, flat 4A' })).toBeVisible();

  // The strip on the form leads to the same screen.
  await again.win.getByRole('link', { name: 'Requirements' }).click();
  await again.win.getByRole('button', { name: 'View Karthik Raman' }).click();
  await expect(again.win.getByText('3 properties fit this requirement')).toBeVisible();
  await again.win.getByRole('button', { name: 'See matches' }).click();
  await expect(again.win.getByRole('heading', { name: 'Matches for Karthik Raman' })).toBeVisible();
});

test('matches: Plan site visit asks first, then moves a new buyer and adds the note', async () => {
  const { win } = await launch();
  const made = await win.evaluate(() =>
    window.api.requirements.saveChanges({
      values: {
        party: 'buyer',
        name: 'Visit Tester',
        locationText: 'Velachery',
        contact: '98400 00778',
        stage: 'new',
        handledBy: 'u-priya',
        data: { propertyType: 'apartment', size: '3bhk', budget: { min: 9_500_000, max: 11_000_000 } },
      },
    }),
  );
  if (!made.ok) throw new Error(made.message);

  await win.evaluate((id) => {
    window.location.hash = `#/matches/${id}`;
  }, made.data.id);
  await expect(win.getByRole('heading', { name: 'Matches for Visit Tester' })).toBeVisible();
  await win
    .getByRole('heading', { name: 'Marudham Homes, flat 7B' })
    .locator('xpath=ancestor::li')
    .getByRole('button', { name: 'Plan site visit' })
    .click();
  const dialog = win.getByRole('dialog', { name: 'Plan a site visit for Visit Tester?' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Plan site visit' }).click();
  await expect(win.getByText('Site visit planned for Visit Tester.')).toBeVisible();

  const after = await win.evaluate((id) => window.api.requirements.get(id), made.data.id);
  if (!after.ok) throw new Error(after.message);
  expect(after.data.requirement?.stage).toBe('siteVisit');
  const notes = await win.evaluate((id) => window.api.callNotes.list(id), made.data.id);
  if (!notes.ok) throw new Error(notes.message);
  expect(notes.data[0]?.body).toBe('Site visit planned for Marudham Homes, flat 7B.');
});
