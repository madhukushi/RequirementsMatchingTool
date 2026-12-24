import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import type { ConfigStore, ConnectionConfig } from './ConnectionService';

/** Remembers which Sheet this computer uses, in the app's data folder. Nothing secret is in it. */
export class FileConfigStore implements ConfigStore {
  constructor(private readonly file: string) {}

  load(): ConnectionConfig | null {
    if (!existsSync(this.file)) return null;
    try {
      const c = JSON.parse(readFileSync(this.file, 'utf8')) as Partial<ConnectionConfig>;
      return c.spreadsheetId && c.folderId && c.email
        ? { spreadsheetId: c.spreadsheetId, folderId: c.folderId, email: c.email }
        : null;
    } catch {
      return null;
    }
  }

  save(config: ConnectionConfig): void {
    const tmp = `${this.file}.tmp`;
    writeFileSync(tmp, JSON.stringify(config));
    renameSync(tmp, this.file);
  }

  clear(): void {
    rmSync(this.file, { force: true });
  }
}
