import { safeStorage } from 'electron';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import type { TokenSet, TokenStore } from './GoogleAuth';

/** Keeps the Google sign-in encrypted with the Windows account (Electron safeStorage). Never plain text, never in the Sheet. */
export class SafeStorageTokenStore implements TokenStore {
  constructor(private readonly file: string) {}

  load(): TokenSet | null {
    if (!existsSync(this.file) || !safeStorage.isEncryptionAvailable()) return null;
    try {
      return JSON.parse(safeStorage.decryptString(readFileSync(this.file))) as TokenSet;
    } catch {
      return null;
    }
  }

  save(tokens: TokenSet): void {
    if (!safeStorage.isEncryptionAvailable())
      throw new Error('This computer cannot keep the sign-in safe, so it was not saved.');
    writeFileSync(this.file, safeStorage.encryptString(JSON.stringify(tokens)));
  }

  clear(): void {
    rmSync(this.file, { force: true });
  }
}
