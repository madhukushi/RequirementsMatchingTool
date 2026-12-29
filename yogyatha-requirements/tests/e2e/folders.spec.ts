import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, expect, _electron as electron, type ElectronApplication } from '@playwright/test';
import { writeDocx, writePdf, writePptx, writeXlsx } from '../unit/helpers/fileFixtures';
import { target } from './target';

let root: string;
const apps: ElectronApplication[] = [];

test.beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'yogyatha-e2e-folders-'));
});
test.afterEach(async () => {
  for (const app of apps.splice(0)) await app.close().catch(() => undefined);
  rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

async function launch() {
  const app = await electron.launch({
    ...target,
    env: { ...process.env, YOGYATHA_USER_DATA: join(root, 'data') },
  });
  apps.push(app);
  const win = await app.firstWindow();
  await expect(win.getByRole('status').filter({ hasText: 'Shared database up to date' })).toBeVisible();
  return { app, win };
}

test('folders: an admin chooses a folder, every kind of file is read and found, new files are noticed, and it survives a restart', async () => {
  const folder = join(root, 'Properties');
  mkdirSync(folder);
  mkdirSync(join(root, 'data'));
  await writeXlsx(join(folder, 'Land list 2026.xlsx'), {
    Plots: [
      ['Plot', 'Sq ft', 'Price (lakh)', 'Location'],
      ['P-12', 4800, 220, 'Sholinganallur'],
    ],
  });
  await writeDocx(join(folder, 'letter.docx'), ['A villa in Uthandi is ready to view. Call 98400 00112.']);
  await writePptx(join(folder, 'deck.pptx'), [{ text: 'New launch in Siruseri' }]);
  writePdf(join(folder, 'brochure.pdf'), ['Apartments in Navalur']);
  writeFileSync(join(folder, 'notes.md'), '# Notes\n\nOwner in Kelambakkam wants a quick sale.');

  const first = await launch();
  await first.win.evaluate(() => window.api.session.switchDemoUser('u-admin'));
  await first.win.reload();
  // The system dialog cannot be driven by a test, so its answer is set in the main process.
  await first.app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [path] });
  }, folder);

  const { win } = first;
  await win.getByRole('link', { name: 'Files and sync' }).click();
  await win.getByRole('button', { name: 'Change folders' }).click();
  await win.screenshot({ path: '.shots/6-folders-consent.png' });
  await win.getByRole('button', { name: 'I understand, continue' }).click();
  await win.getByRole('button', { name: 'Add folder' }).click();
  await expect(win.getByText('5 files read. Up to date.')).toBeVisible({ timeout: 30_000 });
  await win.screenshot({ path: '.shots/6-folders.png' });

  const search = (w: typeof win, query: string) =>
    w.evaluate(async (q) => {
      const res = await window.api.index.search({ query: q });
      return res.ok ? res.data.map((h) => h.fileName) : [res.message];
    }, query);
  expect((await search(win, 'land near Sholinganallur'))[0]).toBe('Land list 2026.xlsx');
  expect(await search(win, 'Uthandi')).toEqual(['letter.docx']);
  expect(await search(win, 'Siruseri')).toEqual(['deck.pptx']);
  expect(await search(win, 'Navalur')).toEqual(['brochure.pdf']);
  expect(await search(win, 'Kelambakkam')).toEqual(['notes.md']);
  expect(await search(win, '98400')).toEqual([]);

  writeFileSync(join(folder, 'added later.txt'), 'Plot in Thiruporur.');
  await expect(win.getByText('6 files read. Up to date.')).toBeVisible({ timeout: 30_000 });
  await win.getByRole('dialog').getByRole('button', { name: 'Close' }).last().click();
  await expect(win.getByRole('row').filter({ hasText: '(this computer)' })).toContainText('Properties');
  await win.screenshot({ path: '.shots/6-files-sync.png' });
  await first.app.close();

  const second = await launch();
  await expect.poll(() => search(second.win, 'Thiruporur')).toEqual(['added later.txt']);
});
