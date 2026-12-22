import { app, ipcMain } from 'electron';
import Database from 'better-sqlite3';
import { appInfoSchema, type AppInfo, type IpcResult } from '../../shared/ipc';
import { channels } from '../../shared/channels';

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
}
