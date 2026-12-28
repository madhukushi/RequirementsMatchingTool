import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, expect, _electron as electron, type ElectronApplication } from '@playwright/test';
import { startFakeOllama } from '../unit/helpers/fakeOllama';

let dataDir: string;
let app: ElectronApplication | null = null;

test.beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'yogyatha-e2e-ask-'));
});
test.afterEach(async () => {
  await app?.close().catch(() => undefined);
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

test('ask AI: Ctrl+K from any screen, the answer with its files, then keyword results when the AI stops', async () => {
  const fake = await startFakeOllama(() =>
    JSON.stringify({ answer: 'Plot 18 is the largest, at 3 grounds and ₹1.65 crore.', sources: ['S1'] }),
  );
  app = await electron.launch({
    args: ['.'],
    env: { ...process.env, YOGYATHA_USER_DATA: dataDir, YOGYATHA_AI_URL: fake.url },
  });
  const win = await app.firstWindow();
  await expect(win.getByRole('status').filter({ hasText: 'Shared database up to date' })).toBeVisible();

  await win.keyboard.press('Control+k');
  await win.keyboard.type('Which land above 2 grounds do we have near Sholinganallur?');
  await win.keyboard.press('Enter');
  await expect(win.getByRole('heading', { name: 'Ask AI' })).toBeVisible();
  await expect(win.getByText('Plot 18 is the largest, at 3 grounds and ₹1.65 crore.')).toBeVisible();
  await expect(win.getByRole('table', { name: 'Results' })).toContainText('Plot 18, Sholinganallur');
  await expect(win.getByRole('region', { name: 'Files used in this answer' })).toContainText(
    'Land list.xlsx',
  );
  await expect(win.getByText(/83 files were not checked/)).toBeVisible();
  await win.screenshot({ path: '.shots/5-ask-ai.png' });

  await fake.close();
  await win.getByRole('textbox', { name: /Ask about a customer/ }).fill('land near Sholinganallur');
  await win.getByRole('button', { name: 'Ask', exact: true }).click();
  await expect(win.getByText('AI is not available. Showing keyword results.')).toBeVisible();
  await expect(win.getByRole('table', { name: 'Results' })).toContainText('Plot 7, Sholinganallur');
  // The table is never squeezed, which would hide its last rows.
  const cut = await win
    .getByRole('table', { name: 'Results' })
    .evaluate((t) => t.getBoundingClientRect().height - (t.parentElement?.parentElement?.clientHeight ?? 0));
  expect(cut).toBeLessThanOrEqual(1);
  await win.screenshot({ path: '.shots/5-ask-ai-keyword.png' });

  await win.getByRole('link', { name: 'Files and sync' }).click();
  await expect(win.getByRole('heading', { name: 'AI on this computer' })).toBeVisible();
  await expect(win.getByText(/Not set up/)).toBeVisible();
});
