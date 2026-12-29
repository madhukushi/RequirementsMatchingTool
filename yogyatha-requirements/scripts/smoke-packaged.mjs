// Launches the packaged app (release/practice/win-unpacked) on an empty data folder and checks that the shell renders,
// the native SQLite module loads, and demo mode has its 30 sample requirements.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron as electron } from '@playwright/test';

const dataDir = mkdtempSync(join(tmpdir(), 'yogyatha-smoke-'));
const app = await electron.launch({
  executablePath: 'release/practice/win-unpacked/Yogyatha Requirements Practice.exe',
  env: { ...process.env, YOGYATHA_USER_DATA: dataDir },
});
try {
  const win = await app.firstWindow();
  await win.getByRole('link', { name: 'Requirements' }).waitFor({ timeout: 15000 });
  const info = await win.evaluate(() => window.api.app.info());
  const list = await win.evaluate(() => window.api.requirements.list());
  console.log(
    JSON.stringify({ sqlite: info.ok && info.data.sqlite, requirements: list.ok && list.data.length }),
  );
  process.exitCode = info.ok && /^3\./.test(info.data.sqlite) && list.ok && list.data.length === 30 ? 0 : 1;
} finally {
  await app.close();
  rmSync(dataDir, { recursive: true, force: true });
}
