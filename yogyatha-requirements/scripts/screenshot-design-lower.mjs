// Screenshots the lower half of the /design page and the open dialog.
import { _electron as electron } from '@playwright/test';

const outDir = process.argv[2] ?? '.shots';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const app = await electron.launch({
  args: ['.'],
  env: { ...process.env, YOGYATHA_USER_DATA: mkdtempSync(join(tmpdir(), 'yogyatha-shot-')) },
});
const win = await app.firstWindow();
await win.waitForTimeout(500);
await win.evaluate(() => (window.location.hash = '#/design'));
await win.waitForTimeout(300);
await win.locator('main').evaluate((el) => el.scrollTo(0, el.scrollHeight));
await win.waitForTimeout(200);
await win.screenshot({ path: `${outDir}/design_lower.png` });
await win.getByRole('button', { name: 'Open dialog' }).click();
await win.waitForTimeout(300);
await win.screenshot({ path: `${outDir}/design_dialog.png` });
await app.close();
