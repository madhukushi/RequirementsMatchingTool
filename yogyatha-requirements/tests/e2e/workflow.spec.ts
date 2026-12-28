import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test';

let dataDir: string;
const apps: ElectronApplication[] = [];

test.beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'yogyatha-e2e-workflow-'));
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

/** A real mouse drag, in steps, because the board starts a drag only after the pointer has moved a little. */
async function drag(win: Page, from: ReturnType<Page['locator']>, to: ReturnType<Page['locator']>) {
  const a = (await from.boundingBox())!;
  const b = (await to.boundingBox())!;
  await win.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await win.mouse.down();
  await win.mouse.move(a.x + a.width / 2 + 10, a.y + a.height / 2 + 10, { steps: 4 });
  await win.mouse.move(b.x + b.width / 2, b.y + 120, { steps: 20 });
  // Let the drag library see the pointer over the column before it is released.
  await win.waitForTimeout(100);
  await win.mouse.up();
}

/** The drag library ignores clicks for a moment after a drop. A person cannot click that fast, so the test waits too. */
const settle = (win: Page) => win.waitForTimeout(150);

const column = (win: Page, stage: string) => win.getByRole('region', { name: new RegExp(`^${stage},`) });

test('workflow board: drag changes the stage everywhere, Closed asks first, and it survives a restart', async () => {
  const { win } = await launch();
  const made = await win.evaluate(() =>
    window.api.requirements.saveChanges({
      values: {
        party: 'buyer',
        name: 'Board Tester',
        locationText: 'Velachery',
        contact: '98400 00777',
        stage: 'new',
        handledBy: 'u-priya',
        data: { propertyType: 'apartment', size: '3bhk' },
      },
    }),
  );
  if (!made.ok) throw new Error(made.message);
  const id = made.data.id;

  await win.getByRole('link', { name: 'Workflow' }).click();
  await expect(win.getByRole('heading', { name: 'Workflow' })).toBeVisible();
  await win.getByRole('combobox', { name: 'Time range' }).selectOption('all');
  await expect(column(win, 'New').getByRole('button', { name: /^Board Tester/ })).toBeVisible();
  await win.screenshot({ path: '.shots/3-workflow.png' });

  // Drag to Called: the card moves, the record is saved, and Waiting on stays with the team.
  await drag(win, column(win, 'New').getByRole('button', { name: /^Board Tester/ }), column(win, 'Called'));
  await expect(column(win, 'Called').getByRole('button', { name: /^Board Tester/ })).toBeVisible();
  const afterCalled = await win.evaluate((x) => window.api.requirements.get(x), id);
  expect(afterCalled.ok && afterCalled.data.requirement?.stage).toBe('called');
  // A drag is not a click: the board is still showing.
  await expect(win.getByRole('heading', { name: 'Workflow' })).toBeVisible();

  // Drag to Closed: it asks first. Keeping it leaves the card where it was.
  const card = column(win, 'Called').getByRole('button', { name: /^Board Tester/ });
  await drag(win, card, column(win, 'Closed'));
  const dialog = win.getByRole('dialog', { name: 'Move Board Tester to Closed?' });
  await expect(dialog).toBeVisible();
  await settle(win);
  await dialog.getByRole('button', { name: 'Keep it where it is' }).click();
  await expect(column(win, 'Called').getByRole('button', { name: /^Board Tester/ })).toBeVisible();

  await expect(dialog).toBeHidden();
  await drag(win, card, column(win, 'Closed'));
  await expect(dialog).toBeVisible();
  await settle(win);
  await dialog.getByRole('button', { name: 'Move to Closed' }).click();
  const closed = column(win, 'Closed').getByRole('button', { name: /^Board Tester/ });
  await expect(closed).toBeVisible();
  await expect(closed.getByText('Sale registered')).toBeVisible();

  // The form and the list show the new stage.
  await closed.click();
  await expect(win.getByRole('combobox', { name: 'Stage' })).toHaveValue('closed');
  await win.getByRole('link', { name: 'Requirements' }).click();
  await win.getByPlaceholder('Name, number or area').fill('Board Tester');
  await expect(win.getByRole('row', { name: /Board Tester/ })).toContainText('Closed');

  // And after a restart.
  await win.close();
  await apps.pop()?.close();
  const again = await launch();
  const saved = await again.win.evaluate((x) => window.api.requirements.get(x), id);
  expect(saved.ok && saved.data.requirement?.stage).toBe('closed');
  expect(saved.ok && saved.data.requirement?.waitingOn).toBe('none');
});
