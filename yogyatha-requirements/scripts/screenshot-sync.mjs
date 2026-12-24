// Screenshots of Files and sync (Figma 6), as Priya (staff) like the design. Usage: node scripts/screenshot-sync.mjs <outDir>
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
await win.getByRole('status').filter({ hasText: 'Shared database up to date' }).waitFor();
await win.getByRole('link', { name: 'Files and sync' }).click();
await win.getByRole('table', { name: 'Computers with this app' }).waitFor();
await win.waitForTimeout(400);
await win.screenshot({ path: `${outDir}/6-files-sync.png` });
await win.getByRole('button', { name: 'Add a computer' }).click();
await win.waitForTimeout(300);
await win.screenshot({ path: `${outDir}/6b-add-computer.png` });
await app.close();
