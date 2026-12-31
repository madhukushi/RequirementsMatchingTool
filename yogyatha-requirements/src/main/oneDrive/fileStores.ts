import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import type { SecretPersistence } from './OneDriveAuth';

/** Stores the already encrypted OneDrive token payload in the app data directory. */
export class FileOneDriveTokenPersistence implements SecretPersistence {
  constructor(private readonly file: string) {}

  read(): string | null {
    return existsSync(this.file) ? readFileSync(this.file, 'utf8') : null;
  }

  write(value: string): void {
    const tmp = `${this.file}.tmp`;
    writeFileSync(tmp, value);
    renameSync(tmp, this.file);
  }

  clear(): void {
    rmSync(this.file, { force: true });
  }
}
