import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import { basename, extname, join, sep } from 'node:path';
import {
  indexedExtensions,
  maxFileBytes,
  fileTypeOf,
  type IndexedExtension,
  type IndexProgress,
  type IndexState,
} from '../../shared/files';
import type { SourceFileType, StoredProperty } from '../../shared/properties';
import { stripContacts } from '../../shared/sanitize';
import { chunkParts } from './chunk';
import { extract } from './extractors';
import { findProperties } from './propertyRows';
import type { IndexStore, FileStatus } from './IndexStore';

export interface IndexerOptions {
  store: IndexStore;
  /** The name of this computer, shown beside every file it holds. */
  computerName: string;
  clock?: () => Date;
  onProgress?: (progress: IndexProgress) => void;
  /** Called with every property row found in this computer's spreadsheets, after each run. */
  onProperties?: (rows: StoredProperty[]) => void;
  /** Watch the folders for new and changed files. Tests can turn it off. */
  watch?: boolean;
}

/** A name the indexer leaves alone: hidden files and folders, and the lock files Office leaves beside open documents. */
export const isIgnoredName = (name: string): boolean => name.startsWith('.') || name.startsWith('~$');

export function extensionOf(path: string): IndexedExtension | undefined {
  const ext = extname(path).slice(1).toLowerCase();
  return (indexedExtensions as readonly string[]).includes(ext) ? (ext as IndexedExtension) : undefined;
}

/** Is this path the folder itself, or somewhere below it? Windows ignores upper and lower case. */
export function isInside(path: string, folder: string): boolean {
  const same = (p: string) => (process.platform === 'win32' ? p.toLowerCase() : p);
  const parent = same(folder);
  return same(path) === parent || same(path).startsWith(parent.endsWith(sep) ? parent : parent + sep);
}

const hashFile = (path: string): Promise<string> =>
  new Promise((resolve, reject) => {
    const hash = createHash('sha256');
    createReadStream(path)
      .on('data', (d) => hash.update(d))
      .on('error', reject)
      .on('end', () => resolve(hash.digest('hex')));
  });

const yieldToApp = (): Promise<void> => new Promise((r) => setImmediate(r));

/**
 * Reads the files in the chosen folders (docs/05 section 2): scan, read what is new or changed, split into chunks,
 * keep them in the search index, and find property rows in spreadsheets. It only ever reads files. One file at a time,
 * with a pause between files so the window stays responsive.
 */
export class Indexer {
  private readonly store: IndexStore;
  private readonly clock: () => Date;
  private readonly queue = new Set<string>();
  private running = false;
  /** Scans waiting or running. They run one after another, so a change made during a scan is never lost. */
  private scans = 0;
  private chain: Promise<void> = Promise.resolve();
  private idleWaiters: (() => void)[] = [];
  private watcher: { close(): Promise<void> } | null = null;
  private publishTimer: ReturnType<typeof setTimeout> | null = null;
  private closed = false;
  private stopWaiting: () => void = () => undefined;

  constructor(private readonly options: IndexerOptions) {
    this.store = options.store;
    this.clock = options.clock ?? (() => new Date());
  }

  // ---- settings ----

  folders(): string[] {
    return this.store.folders();
  }

  paused(): boolean {
    return this.store.getMeta('paused') === '1';
  }

  /** Starts reading the saved folders and watching them. Returns at once, so it never holds up the app opening. */
  start(): void {
    void this.schedule(async () => {
      await this.watch();
      await this.scan(false);
    });
  }

  /** Files outside the new list leave the index at once. The rest of the work runs on its own (use `idle()` to wait). */
  setFolders(paths: readonly string[]): void {
    this.store.setFolders(paths);
    for (const path of this.queue) if (!this.wanted(path)) this.queue.delete(path);
    let removed = false;
    for (const row of this.store.allPaths()) {
      if (this.wanted(row.path)) continue;
      this.store.removeId(row.id);
      removed = true;
    }
    if (removed) this.publish();
    this.start();
  }

  private wanted(path: string): boolean {
    return this.store.folders().some((folder) => isInside(path, folder));
  }

  pause(): void {
    this.store.setMeta('paused', '1');
    this.emit();
  }

  resume(): void {
    this.store.setMeta('paused', '0');
    void this.drain();
  }

  // ---- progress ----

  progress(): IndexProgress {
    const counts = this.store.counts();
    const state: IndexState = this.paused()
      ? 'paused'
      : this.scans > 0
        ? 'scanning'
        : this.running || this.queue.size > 0
          ? 'indexing'
          : 'idle';
    return {
      state,
      indexed: counts.byStatus['indexed'] ?? 0,
      waiting: this.queue.size,
      lastRunAt: this.store.getMeta('lastRunAt') ?? null,
      needsOcr: counts.byStatus['needsOcr'] ?? 0,
      unreadable: counts.byStatus['unreadable'] ?? 0,
      tooBig: counts.byStatus['tooBig'] ?? 0,
    };
  }

  private emit(): void {
    if (!this.closed) this.options.onProgress?.(this.progress());
  }

  /** Resolves when nothing is waiting and nothing is being read. For tests and for "read again" to know it is done. */
  idle(): Promise<void> {
    if (!this.running && this.scans === 0 && (this.queue.size === 0 || this.paused()))
      return Promise.resolve();
    return new Promise((resolve) => this.idleWaiters.push(resolve));
  }

  // ---- scanning ----

  /**
   * Looks at every file in the folders. Files that are gone leave the index. Files that are new or whose size or time
   * changed are queued, and `force` also queues the ones that could not be read last time.
   */
  rescan(force = false): Promise<void> {
    return this.schedule(() => this.scan(force));
  }

  private schedule(work: () => Promise<void>): Promise<void> {
    this.scans += 1;
    this.chain = this.chain
      .then(async () => {
        if (this.closed) return;
        this.emit();
        await work();
      })
      .catch(() => undefined)
      .then(() => {
        this.scans -= 1;
      });
    return this.chain.then(() => this.drain());
  }

  private async scan(force: boolean): Promise<void> {
    const seen = new Set<string>();
    const unopened: string[] = [];
    for (const folder of this.store.folders()) await this.walk(folder, seen, unopened, force);
    if (this.closed) return;
    for (const row of this.store.allPaths()) {
      // A folder that cannot be opened now (an unplugged drive) keeps what was read from it.
      if (!seen.has(row.path) && !unopened.some((dir) => isInside(row.path, dir)))
        this.store.removeId(row.id);
    }
  }

  private async walk(dir: string, seen: Set<string>, unopened: string[], force: boolean): Promise<void> {
    if (this.closed) return;
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      unopened.push(dir); // skipped, the rest still runs
      return;
    }
    for (const entry of entries) {
      if (isIgnoredName(entry.name)) continue;
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        await this.walk(full, seen, unopened, force);
      } else if (entry.isFile() && extensionOf(full)) {
        seen.add(full);
        try {
          const info = await stat(full);
          if (this.closed) return;
          const row = this.store.fileByPath(full);
          const unchanged = row && row.size === info.size && row.modifiedAt === Math.floor(info.mtimeMs);
          if (!unchanged || (force && row?.status === 'unreadable')) this.queue.add(full);
        } catch {
          // The file went away between listing and reading. The next scan sorts it out.
        }
      }
    }
    await yieldToApp();
  }

  // ---- reading ----

  private async drain(): Promise<void> {
    if (this.running || this.closed) return;
    this.running = true;
    try {
      while (!this.closed && !this.paused()) {
        const next = this.queue.values().next();
        if (next.done) break;
        this.queue.delete(next.value);
        await this.readFile(next.value);
        this.emit();
        await yieldToApp();
      }
    } finally {
      this.running = false;
    }
    if (this.closed) return;
    if (!this.paused() && this.queue.size === 0) {
      this.store.setMeta('lastRunAt', this.clock().toISOString());
      this.publish();
    }
    this.emit();
    if (this.scans === 0) {
      const waiters = this.idleWaiters.splice(0);
      for (const w of waiters) w();
    }
  }

  private async readFile(path: string): Promise<void> {
    const ext = extensionOf(path);
    if (!ext) return;
    const at = this.clock().toISOString();
    try {
      const info = await stat(path);
      const base = { path, size: info.size, modifiedAt: Math.floor(info.mtimeMs), ext };
      if (info.size > maxFileBytes) {
        this.store.saveFile({ ...base, hash: '', status: 'tooBig' }, [], [], at);
        return;
      }
      const hash = await hashFile(path);
      const old = this.store.fileByPath(path);
      // Only a file whose content changed is read again (docs/05 section 2 step 2).
      if (old && old.hash === hash && old.status !== 'unreadable') {
        this.store.touch(old.id, base.modifiedAt);
        return;
      }
      const result = await extract(path, ext);
      if (!this.wanted(path)) return; // its folder was removed while it was being read
      const status: FileStatus = result.needsOcr ? 'needsOcr' : 'indexed';
      // Phone numbers and email addresses never reach the index (docs/07 section E).
      const chunks = chunkParts(result.parts.map((p) => ({ ...p, text: stripContacts(p.text) })));
      const properties = result.sheets
        ? findProperties(result.sheets, {
            path,
            fileName: basename(path),
            computerId: this.options.computerName,
            computerName: this.options.computerName,
            now: this.clock(),
          })
        : [];
      this.store.saveFile({ ...base, hash, status }, chunks, properties, at);
    } catch {
      // Damaged, locked or password protected. The reason is not logged, because it could name private files.
      try {
        const info = await stat(path);
        this.store.saveFile(
          {
            path,
            size: info.size,
            modifiedAt: Math.floor(info.mtimeMs),
            ext,
            hash: '',
            status: 'unreadable',
          },
          [],
          [],
          at,
        );
      } catch {
        this.store.removePath(path);
      }
    }
  }

  /** Sends the property rows found so far, once a run has finished. */
  private publish(): void {
    const had = this.store.getMeta('published') === '1';
    if (this.store.folders().length === 0 && !had) return;
    this.store.setMeta('published', '1');
    this.options.onProperties?.(this.store.properties());
  }

  // ---- watching ----

  private async watch(): Promise<void> {
    await this.watcher?.close();
    this.watcher = null;
    const folders = this.store.folders();
    if (!this.options.watch || folders.length === 0 || this.closed) return;
    const { watch } = await import('chokidar');
    if (this.closed) return;
    const w = watch(folders, {
      ignoreInitial: true,
      awaitWriteFinish: { stabilityThreshold: 600, pollInterval: 100 },
      ignored: (path) => basename(path).startsWith('.') || basename(path).startsWith('~$'),
    });
    const changed = (path: string) => {
      if (!extensionOf(path)) return;
      this.queue.add(path);
      void this.drain();
    };
    w.on('add', changed).on('change', changed);
    w.on('unlink', (path) => {
      this.queue.delete(path);
      this.store.removePath(path);
      this.emit();
      if (this.publishTimer) clearTimeout(this.publishTimer);
      this.publishTimer = setTimeout(() => this.publish(), 500);
    });
    w.on('error', () => undefined);
    this.watcher = w;
    // Wait until the watcher is set up, so a file added from now on is never missed. The scan that follows covers the rest.
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, 10_000);
      this.stopWaiting = resolve;
      w.once('ready', () => {
        clearTimeout(timer);
        resolve();
      });
    });
  }

  async close(): Promise<void> {
    this.closed = true;
    this.stopWaiting();
    // The caller closes the index next, so the scan and the file being read must finish first.
    await this.chain;
    while (this.running) await new Promise((r) => setTimeout(r, 10));
    if (this.publishTimer) clearTimeout(this.publishTimer);
    await this.watcher?.close();
    this.watcher = null;
    for (const w of this.idleWaiters.splice(0)) w();
  }

  /** What the other computers see: only the last two parts of each folder, so no Windows user name is shared. */
  summary(): { folders: string[]; fileTypes: SourceFileType[]; fileCount: number } {
    return {
      folders: this.folders().map((f) => f.split(/[\\/]/).filter(Boolean).slice(-2).join('\\')),
      fileTypes: this.fileTypes(),
      fileCount: this.progress().indexed,
    };
  }

  /** The tags of the kinds of files in the index. */
  fileTypes(): SourceFileType[] {
    const byExt = this.store.counts().byExt;
    return (Object.keys(byExt) as IndexedExtension[])
      .map(fileTypeOf)
      .filter((t, i, all) => all.indexOf(t) === i);
  }
}
