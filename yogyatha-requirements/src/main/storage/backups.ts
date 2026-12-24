import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import type { LocalCache } from './LocalCache';

/** Daily copies kept, so a bad import or a damaged file can be rolled back to a recent day. */
export const backupsKept = 7;

const pattern = /^yogyatha-(\d{4}-\d{2}-\d{2})\.db$/;

/**
 * Makes one copy of the local database for `day` (YYYY-MM-DD) in the `backups` folder, unless that day already has
 * one, then removes the oldest copies beyond the last seven. Returns the file written, or null when there was
 * nothing to do. A failure never stops the app: the next start tries again.
 */
export async function backupDaily(cache: LocalCache, dataDir: string, day: string): Promise<string | null> {
  try {
    const dir = join(dataDir, 'backups');
    mkdirSync(dir, { recursive: true });
    const target = join(dir, `yogyatha-${day}.db`);
    let written: string | null = null;
    if (!existsSync(target)) {
      // SQLite's own online backup copies a consistent snapshot, even while the app is writing.
      await cache.backupTo(target);
      written = target;
    }
    const files = readdirSync(dir)
      .filter((f) => pattern.test(f))
      .sort();
    for (const old of files.slice(0, Math.max(0, files.length - backupsKept))) {
      rmSync(join(dir, old), { force: true });
    }
    return written;
  } catch {
    return null;
  }
}
