import { app, BrowserWindow, dialog, shell } from 'electron';
import { join } from 'node:path';
import { registerAppHandlers } from './ipc/app';
import { registerHandlers } from './ipc/register';
import { createBackend, type Backend } from './backend';
import { channels } from '../shared/channels';
import { colors, sizes } from '../renderer/styles/tokens';

const devUrl = process.env.VITE_DEV_SERVER_URL;

// Tests start the app with their own empty data folder.
if (process.env.YOGYATHA_USER_DATA) app.setPath('userData', process.env.YOGYATHA_USER_DATA);

let backend: Backend | null = null;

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
      backend = await createBackend({
        dataDir: app.getPath('userData'),
        // Tell every window when the sync state changes (the title bar shows it).
        onSyncStatus: (status) => {
          for (const win of BrowserWindow.getAllWindows())
            win.webContents.send(channels.sync.statusChanged, status);
        },
      });
      registerHandlers(backend);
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
    if (closed || !backend) return;
    event.preventDefault();
    closed = true;
    void backend
      .close()
      .catch(() => undefined)
      .finally(() => app.quit());
  });
}
