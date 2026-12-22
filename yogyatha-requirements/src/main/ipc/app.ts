import { app, ipcMain, shell } from 'electron';
import Database from 'better-sqlite3';
import { appInfoSchema, type AppInfo, type IpcResult } from '../../shared/ipc';
import { channels } from '../../shared/channels';
import { mapUrl } from '../../shared/validation';

function readSqliteVersion(): string {
  // In-memory database: proves the native module loads inside Electron.
  const db = new Database(':memory:');
  try {
    const row = db.prepare('select sqlite_version() as v').get() as { v: string };
    return row.v;
  } finally {
    db.close();
  }
}

export function registerAppHandlers(): void {
  ipcMain.handle(channels.appInfo, (): IpcResult<AppInfo> => {
    try {
      const data = appInfoSchema.parse({
        name: app.getName(),
        version: app.getVersion(),
        electron: process.versions.electron,
        sqlite: readSqliteVersion(),
      });
      return { ok: true, data };
    } catch (err) {
      return {
        ok: false,
        code: 'APP_INFO_FAILED',
        message: err instanceof Error ? err.message : 'Unknown error',
      };
    }
  });

  ipcMain.handle(channels.openMap, async (_event, text: unknown): Promise<IpcResult<null>> => {
    const url = typeof text === 'string' && text.length < 2000 ? mapUrl(text) : null;
    if (!url)
      return { ok: false, code: 'VALIDATION', message: 'Enter a map link or coordinates like 12.98, 80.21' };
    await shell.openExternal(url);
    return { ok: true, data: null };
  });
}
