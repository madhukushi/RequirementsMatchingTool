import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test';
import { auditKeyboard, auditScreen } from './a11y';

let dataDir: string;
let app: ElectronApplication | null = null;

test.beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'yogyatha-e2e-a11y-'));
});
test.afterEach(async () => {
  await app?.close().catch(() => undefined);
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

async function launch(width: number, height: number, admin = false): Promise<Page> {
  app = await electron.launch({ args: ['.'], env: { ...process.env, YOGYATHA_USER_DATA: dataDir } });
  const win = await app.firstWindow();
  await app.evaluate(
    ({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0]?.setContentSize(size.width, size.height),
    { width, height },
  );
  await expect(win.getByRole('status').filter({ hasText: 'Shared database up to date' })).toBeVisible();
  if (admin) {
    await win.evaluate(() => window.api.session.switchDemoUser('u-admin'));
    await win.reload();
    await expect(win.getByRole('link', { name: 'Form settings' })).toBeVisible();
  }
  return win;
}

const go = (win: Page, path: string) => win.evaluate((p) => (window.location.hash = `#${p}`), path);
const heading = (win: Page, name: string | RegExp) => win.getByRole('heading', { level: 1, name });

interface Stop {
  name: string;
  open: (win: Page) => Promise<void>;
}

const idOf = (win: Page, name: string) =>
  win.evaluate(async (n) => {
    const res = await window.api.requirements.list({ search: n });
    return res.ok ? (res.data[0]?.id ?? '') : '';
  }, name);

const staffStops: Stop[] = [
  {
    name: 'Requirements',
    open: async (win) => {
      await go(win, '/requirements');
      await expect(win.getByRole('row', { name: /Karthik Raman/ })).toBeVisible();
    },
  },
  {
    name: 'Delete a requirement',
    open: async (win) => {
      await win.getByRole('button', { name: 'Delete Karthik Raman' }).click();
      await expect(win.getByRole('dialog')).toBeVisible();
    },
  },
  {
    name: 'New requirement',
    open: async (win) => {
      await go(win, '/new');
      await expect(win.getByRole('combobox', { name: 'Location' })).toBeVisible();
    },
  },
  {
    name: 'New requirement with errors',
    open: async (win) => {
      await win.getByRole('button', { name: 'Save changes' }).click();
      await expect(win.getByText('Check the fields marked in red.')).toBeVisible();
    },
  },
  ...['Karthik Raman', 'Marudham Homes', 'YR-0152'].map((who) => ({
    name: `Form of ${who}`,
    open: async (win: Page) => {
      await go(win, `/requirement/${await idOf(win, who)}`);
      await expect(
        win.getByRole('region', { name: 'Call notes' }).getByRole('listitem').first(),
      ).toBeVisible();
    },
  })),
  {
    name: 'Workflow',
    open: async (win) => {
      await go(win, '/workflow');
      await expect(win.getByRole('button', { name: /^Karthik Raman, in/ })).toBeVisible();
    },
  },
  {
    name: 'Matches, choose',
    open: async (win) => {
      await go(win, '/matches');
      await expect(win.getByRole('textbox', { name: 'Choose a requirement' })).toBeVisible();
    },
  },
  {
    name: 'Matches',
    open: async (win) => {
      await go(win, `/matches/${await idOf(win, 'Karthik Raman')}`);
      await expect(win.getByRole('button', { name: /Plan site visit/ }).first()).toBeVisible();
    },
  },
  {
    name: 'Ask AI, empty',
    open: async (win) => {
      await go(win, '/ask-ai');
      await expect(win.getByRole('button', { name: /Who has not been called/ })).toBeVisible();
    },
  },
  {
    name: 'Ask AI, answer',
    open: async (win) => {
      await win.getByRole('textbox', { name: /Ask about a customer/ }).fill('land near Sholinganallur');
      await win.getByRole('button', { name: 'Ask', exact: true }).click();
      await expect(win.getByRole('table', { name: 'Results' })).toBeVisible();
      await expect(win.getByText('AI is not available. Showing keyword results.')).toBeVisible();
    },
  },
  {
    name: 'Files and sync',
    open: async (win) => {
      await go(win, '/files-sync');
      await expect(heading(win, 'Files and sync')).toBeVisible();
      await expect(win.getByRole('table')).toBeVisible();
    },
  },
];

const adminStops: Stop[] = [
  {
    name: 'Files and sync, admin',
    open: async (win) => {
      await go(win, '/files-sync');
      await expect(win.getByRole('heading', { name: 'AI on this computer' })).toBeVisible();
    },
  },
  {
    name: 'Change folders',
    open: async (win) => {
      await win
        .getByRole('button', { name: /Change folders/ })
        .first()
        .click();
      await expect(win.getByRole('dialog')).toBeVisible();
    },
  },
  {
    name: 'Form fields',
    open: async (win) => {
      await go(win, '/admin/form-settings');
      await expect(win.getByRole('table', { name: 'Fields on the Buyer form' })).toBeVisible();
    },
  },
  {
    name: 'Field settings',
    open: async (win) => {
      await win.getByRole('button', { name: 'Edit Budget' }).click();
      await expect(win.getByRole('textbox', { name: 'Label on the form' })).toBeVisible();
    },
  },
  {
    name: 'Add a field',
    open: async (win) => {
      await win.getByRole('button', { name: 'Add a field' }).click();
      await expect(win.getByRole('dialog')).toBeVisible();
    },
  },
  {
    name: 'Preview form',
    open: async (win) => {
      await win.getByRole('button', { name: 'Preview form' }).click();
      await expect(win.getByRole('dialog')).toBeVisible();
    },
  },
  {
    name: 'Dropdown lists',
    open: async (win) => {
      await win.getByRole('tab', { name: 'Dropdown lists' }).click();
      await expect(win.getByRole('table', { name: /Options in/ })).toBeVisible();
    },
  },
  {
    name: 'New list',
    open: async (win) => {
      await win.getByRole('button', { name: 'New list' }).click();
      await expect(win.getByRole('dialog')).toBeVisible();
    },
  },
];

/** Opens each screen in turn and collects every problem, so one run shows them all. */
async function walk(win: Page, stops: Stop[], keyboard: boolean): Promise<string[]> {
  const found: string[] = [];
  for (const stop of stops) {
    await stop.open(win);
    for (const p of await auditScreen(win)) found.push(`${stop.name}: ${p}`);
    if (keyboard) {
      const { stops: n, problems } = await auditKeyboard(win);
      if (n < 2) found.push(`${stop.name}: only ${n} places to press Tab`);
      for (const p of problems) found.push(`${stop.name}: ${p}`);
    }
    // Esc closes a dialog, and the screen behind it is back.
    if (await win.getByRole('dialog').isVisible()) {
      await win.keyboard.press('Escape');
      if (await win.getByRole('dialog').isVisible()) found.push(`${stop.name}: Esc did not close it`);
    }
  }
  return [...new Set(found)];
}

test('every staff screen can be read and used without a mouse on a 1366 by 768 laptop', async () => {
  test.setTimeout(120_000);
  const win = await launch(1366, 728); // 768 less the Windows taskbar
  expect(await walk(win, staffStops, true)).toEqual([]);
});

test('every admin screen can be read and used without a mouse on a 1366 by 768 laptop', async () => {
  test.setTimeout(120_000);
  const win = await launch(1366, 728, true);
  expect(await walk(win, adminStops, true)).toEqual([]);
});

test('no screen is cut off in the smallest window', async () => {
  test.setTimeout(120_000);
  const win = await launch(1100, 700, true);
  expect(await walk(win, [...staffStops, ...adminStops], false)).toEqual([]);
});
