// Screenshots of Form settings for comparing with Figma 11, 12 and 13. Usage: node scripts/screenshot-admin.mjs <outDir>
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
// Staff type two places that are not on the Areas list yet.
for (const [name, place, contact] of [
  ['Anand R', 'Karapakkam', '9840011111'],
  ['Divya S', 'Velachary', '9840022222'],
])
  await win.evaluate(
    (v) =>
      window.api.requirements.saveChanges({
        values: {
          party: 'buyer',
          name: v[0],
          locationText: v[1],
          contact: v[2],
          stage: 'new',
          handledBy: 'u-priya',
          data: {},
        },
      }),
    [name, place, contact],
  );
await win.evaluate(() => window.api.session.switchDemoUser('u-admin'));
await win.reload();
await win.getByRole('link', { name: 'Form settings' }).click();
await win.getByRole('table', { name: 'Fields on the Buyer form' }).waitFor();
// A hidden field and an unpublished change, as in the design.
await win.getByRole('button', { name: 'Add a field' }).click();
const dialog = win.getByRole('dialog');
await dialog.getByRole('radio', { name: /^Yes or no/ }).click();
await dialog.getByRole('textbox', { name: 'Label on the form' }).fill('Loan approved');
await dialog.getByRole('button', { name: 'Add field' }).click();
await dialog.waitFor({ state: 'hidden' });
await win.getByRole('switch', { name: 'Loan approved is shown' }).click();
await win.getByRole('button', { name: 'Edit Alternate contact' }).click();
await win.waitForTimeout(300);
await win.screenshot({ path: `${outDir}/11-fields.png` });

await win.getByRole('button', { name: 'Add a field' }).click();
const add = win.getByRole('dialog');
await add.getByRole('radio', { name: /^Dropdown/ }).click();
await add.getByRole('textbox', { name: 'Label on the form' }).fill('Loan status');
await win.waitForTimeout(300);
await win.screenshot({ path: `${outDir}/12-add.png` });
await add.getByRole('button', { name: 'Cancel' }).click();

await win.getByRole('tab', { name: 'Dropdown lists' }).click();
await win.getByRole('table', { name: 'Options in Property types' }).waitFor();
await win.waitForTimeout(300);
await win.screenshot({ path: `${outDir}/13-lists.png` });
await win.getByRole('button', { name: 'Review: Areas' }).click();
await win.getByRole('dialog').waitFor();
await win.waitForTimeout(300);
await win.screenshot({ path: `${outDir}/13b-review.png` });
await win.getByRole('button', { name: 'Done' }).click();
await win.getByRole('button', { name: /^Areas/ }).click();
await win.getByRole('table', { name: 'Options in Areas' }).waitFor();
await win.waitForTimeout(300);
await win.screenshot({ path: `${outDir}/13c-areas.png` });
await app.close();
