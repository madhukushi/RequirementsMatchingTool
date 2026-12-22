// Takes screenshots of the built app for comparing with Figma. Usage: node scripts/screenshot.mjs <outDir> <hash> [admin]
import { _electron as electron } from '@playwright/test';

const [outDir, hash = '/requirements', role] = process.argv.slice(2);
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const app = await electron.launch({
  args: ['.'],
  env: { ...process.env, YOGYATHA_USER_DATA: mkdtempSync(join(tmpdir(), 'yogyatha-shot-')) },
});
const win = await app.firstWindow();
await win.setViewportSize({ width: 1440, height: 900 });
await win.waitForTimeout(500); // let the first redirect finish
await win.evaluate((h) => (window.location.hash = '#' + h), hash);
if (role === 'admin') {
  await win.evaluate(() => (window.location.hash = '#/design'));
  await win.getByRole('button', { name: 'View as admin' }).click();
  await win.evaluate((h) => (window.location.hash = '#' + h), hash);
}
await win.waitForTimeout(400);
const name = hash.replace(/\//g, '_') + (role ? '_' + role : '');
await win.screenshot({ path: `${outDir}/${name}.png`, fullPage: hash === '/design' });
await app.close();
