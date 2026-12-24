import { app, BrowserWindow, dialog, shell } from 'electron';
import { join } from 'node:path';
import { registerAppHandlers } from './ipc/app';
import { registerConnectionHandlers } from './ipc/connection';
import { Runtime } from './runtime';
import { colors, sizes } from '../renderer/styles/tokens';

const devUrl = process.env.VITE_DEV_SERVER_URL;

// Tests start the app with their own empty data folder.
if (process.env.YOGYATHA_USER_DATA) app.setPath('userData', process.env.YOGYATHA_USER_DATA);

let runtime: Runtime | null = null;

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1100,
    minHeight: 700,
    show: false,
    backgroundColor: colors.canvas,
    // Custom 48 px title bar drawn by the renderer. Windows draws the window buttons on top of it.
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: colors.nav, symbolColor: colors.onDark, height: sizes.titleBar },
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  win.once('ready-to-show', () => win.show());

  // Never let the renderer navigate away or open new windows. External https links go to the browser.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) void shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event, url) => {
    // The page may reload itself (after the first-run set-up), which is a "navigation" to the same address.
    const here = win.webContents.getURL().split('#')[0];
    if (url.split('#')[0] === here) return;
    if (!devUrl || !url.startsWith(devUrl)) event.preventDefault();
  });

  if (devUrl) void win.loadURL(devUrl);
  else void win.loadFile(join(__dirname, '../renderer/index.html'));
}

// Only one copy of the app per computer.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    const [win] = BrowserWindow.getAllWindows();
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });

  void app.whenReady().then(async () => {
    registerAppHandlers();
    try {
      runtime = new Runtime();
      registerConnectionHandlers(runtime);
      // Opens the app now if it is set up. Otherwise the window starts on the sign-in wizard.
      await runtime.activate();
    } catch (err) {
      dialog.showErrorBox(
        'Yogyatha Requirements',
        err instanceof Error ? err.message : 'The app could not start.',
      );
      app.quit();
      return;
    }
    createWindow();
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', () => app.quit());
  // Closing waits for a sync that is part-way through, so the database is never closed under it.
  let closed = false;
  app.on('before-quit', (event) => {
    if (closed || !runtime) return;
    event.preventDefault();
    closed = true;
    void runtime
      .close()
      .catch(() => undefined)
      .finally(() => app.quit());
  });
}
