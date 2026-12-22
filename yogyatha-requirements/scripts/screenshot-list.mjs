// Screenshots of the Requirements list for comparing with Figma 2 and 8. Usage: node scripts/screenshot-list.mjs <outDir>
import { _electron as electron } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const outDir = process.argv[2] ?? '.shots';
const app = await electron.launch({
  args: ['.'],
  env: { ...process.env, YOGYATHA_USER_DATA: mkdtempSync(join(tmpdir(), 'yogyatha-shot-')) },
});
const win = await app.firstWindow();
await win.setViewportSize({ width: 1440, height: 900 });
await win.waitForTimeout(800);
await win.getByRole('row', { name: /Karthik Raman/ }).click();
await win.waitForTimeout(200);
await win.screenshot({ path: `${outDir}/2-list.png` });
await win.getByRole('button', { name: 'Delete Karthik Raman' }).click();
await win.getByRole('dialog').waitFor();
await win.waitForTimeout(300);
await win.screenshot({ path: `${outDir}/8-delete.png` });
await app.close();
