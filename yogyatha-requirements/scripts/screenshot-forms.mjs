// Screenshots of the requirement forms for comparing with Figma 1A, 1B, 1C, 7 and 10. Usage: node scripts/screenshot-forms.mjs <outDir>
import { _electron as electron } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const outDir = process.argv[2] ?? '.shots';
const id = (n) => `01J0${String(5_000_000 + n).padStart(22, '0')}`;
const app = await electron.launch({
  args: ['.'],
  env: { ...process.env, YOGYATHA_USER_DATA: mkdtempSync(join(tmpdir(), 'yogyatha-shot-')) },
});
const win = await app.firstWindow();
await win.setViewportSize({ width: 1440, height: 900 });
await win.waitForTimeout(600);
const go = async (hash) => {
  await win.evaluate((h) => (window.location.hash = '#' + h), hash);
  await win.waitForTimeout(500);
};

for (const [name, n] of [
  ['1A-buyer', 148],
  ['1B-seller', 152],
  ['1C-builder', 151],
]) {
  await go(`/requirement/${id(n)}`);
  await win.screenshot({ path: `${outDir}/${name}.png` });
}

await go('/new');
await win.getByRole('combobox', { name: 'Location' }).fill('Vel');
await win.waitForTimeout(500);
await win.screenshot({ path: `${outDir}/7-new-location.png` });

await go(`/requirement/${id(148)}`);
const builder = win.getByRole('combobox', { name: 'Builder' });
await builder.fill('Mar');
await win.waitForTimeout(500);
await win.screenshot({ path: `${outDir}/10a-builder-found.png` });
await builder.fill('Pon Vayal Builders');
await win.getByRole('textbox', { name: 'Contact', exact: true }).fill('90030 001');
await win.getByRole('textbox', { name: 'Alternate contact' }).click();
await win.waitForTimeout(400);
await win.screenshot({ path: `${outDir}/10b-builder-new-contact-error.png` });
await app.close();
