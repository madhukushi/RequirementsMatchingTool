import type { BaseRecord, RecordByTable, SyncStatus, TableName } from '../../shared/types';
import { tableNames } from '../../shared/types';
import type { LocalCache, OutboxEntry } from './LocalCache';
import { ConflictError, OfflineError, type StorageAdapter } from './StorageAdapter';

export interface ConflictInfo {
  seq: number;
  table: TableName;
  recordId: string;
  /** The edit made on this PC. */
  mine: Record<string, unknown>;
  /** The shared copy, changed by someone else. */
  theirs: Record<string, unknown>;
}

export type Resolution =
  | { choice: 'mine' }
  | { choice: 'theirs' }
  /** The caller picked each field and sends the merged row. */
  | { choice: 'merge'; merged: Record<string, unknown> };

interface Options {
  tables?: readonly TableName[];
  now?: () => Date;
  onStatus?: (status: SyncStatus) => void;
  /**
   * Called just before a new or edited record is sent. It may do work the record depends on (a photo uploads its
   * picture) and returns the entry as it stands afterwards. A new record this runs for is sent on its own, not in a
   * batch.
   */
  prepare?: (entry: OutboxEntry) => Promise<OutboxEntry>;
  /** Which entries need `prepare`. */
  needsPrepare?: (entry: OutboxEntry) => boolean;
  /** Called after a delete has reached the shared database, to clean up what the record owned. Must not throw. */
  afterDelete?: (table: TableName, recordId: string) => Promise<void>;
}

/** A long outbox is pushed in slices of about this many milliseconds, so the window and its clicks are never kept waiting. */
const sliceMs = 20;

const sameJson = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/**
 * Pushes the outbox to the shared database in order, then pulls what changed (docs/04 section 4).
 * Never overwrites silently: a push that finds a newer shared version becomes a conflict for the user to resolve.
 */
export class SyncEngine {
  private running: Promise<SyncStatus> | null = null;
  /** A sync was asked for while one was running, so another pass is needed for edits made in between. */
  private again = false;
  private last: SyncStatus = { kind: 'upToDate' };
  private timer: ReturnType<typeof setInterval> | null = null;
  /** While above zero, syncs wait. A large import holds the sync so the two do not compete for the same time. */
  private holds = 0;
  private owed = false;
  /** Set when the app is closing: a running sync stops after the entry it is on. */
  private closing = false;
  private readonly tables: readonly TableName[];
  private readonly now: () => Date;

  constructor(
    private readonly cache: LocalCache,
    private readonly adapter: StorageAdapter,
    private readonly opts: Options = {},
  ) {
    this.tables = opts.tables ?? tableNames;
    this.now = opts.now ?? (() => new Date());
  }

  status(): SyncStatus {
    return this.running ? { kind: 'syncing' } : this.last;
  }

  /** Runs every `ms` (default 30 seconds). */
  start(ms = 30_000): void {
    this.stop();
    this.timer = setInterval(() => void this.syncNow(), ms);
    this.timer.unref?.();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /**
   * For closing the app: stops the timer and any new sync, lets the entry being pushed finish, and resolves when
   * nothing is touching the local database any more. Queued entries stay in the outbox for the next start.
   */
  async shutdown(): Promise<void> {
    this.closing = true;
    this.stop();
    await this.running?.catch(() => undefined);
  }

  /**
   * Runs a sync. If one is already running, this joins it and asks for one more pass afterwards, so an edit made
   * while the first pass was in flight is pushed straight away instead of waiting for the next timer tick.
   */
  syncNow(): Promise<SyncStatus> {
    if (this.closing) return Promise.resolve(this.status());
    if (this.holds > 0) {
      this.owed = true;
      return Promise.resolve(this.status());
    }
    if (this.running) {
      this.again = true;
      return this.running;
    }
    this.emit({ kind: 'syncing' });
    this.running = this.runUntilQuiet().finally(() => {
      this.running = null;
      this.emit(this.last);
    });
    return this.running;
  }

  /**
   * Pauses syncing until the returned function is called, then runs the sync that was asked for in the meantime.
   * Used while thousands of records are being added, so one long push is not squeezed in between them.
   */
  hold(): () => void {
    this.holds += 1;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.holds -= 1;
      if (this.holds === 0 && this.owed) {
        this.owed = false;
        void this.syncNow();
      }
    };
  }

  private async runUntilQuiet(): Promise<SyncStatus> {
    let status: SyncStatus;
    do {
      this.again = false;
      status = await this.run();
      // Stop when offline: another pass would only fail again.
    } while (this.again && status.kind !== 'offline' && !this.closing);
    return status;
  }

  conflicts(): ConflictInfo[] {
    return this.cache
      .outbox()
      .filter((e) => e.state === 'conflict' && e.conflictRow)
      .map((e) => ({
        seq: e.seq,
        table: e.table,
        recordId: e.recordId,
        mine: e.payload,
        theirs: e.conflictRow as Record<string, unknown>,
      }));
  }

  async resolveConflict(seq: number, resolution: Resolution): Promise<SyncStatus> {
    const entry = this.cache.outboxEntry(seq);
    if (!entry || entry.state !== 'conflict' || !entry.conflictRow)
      throw new Error(`No conflict for entry ${seq}`);
    const stored = entry.conflictRow as unknown as BaseRecord;

    if (resolution.choice === 'theirs') {
      this.cache.putFromRemote(entry.table, stored);
      this.cache.removeOutbox(seq);
      this.last = this.compute();
      this.emit(this.last);
      return this.last;
    }

    const base = resolution.choice === 'merge' ? { ...resolution.merged, id: entry.recordId } : entry.payload;
    const rebased = { ...base, version: stored.version };
    this.cache.writeLocalCopy(entry.table, rebased as unknown as BaseRecord);
    this.cache.rebaseOutbox(seq, rebased);
    return this.syncNow();
  }

  private emit(status: SyncStatus): void {
    this.opts.onStatus?.(status);
  }

  private compute(problem?: string, offline = false): SyncStatus {
    const waiting = this.cache.outboxCount();
    if (offline) return { kind: 'offline', waiting };
    const conflicts = this.cache.outbox().filter((e) => e.state === 'conflict').length;
    if (problem) return { kind: 'problem', message: problem, waiting };
    if (conflicts > 0) {
      return {
        kind: 'problem',
        message: `${conflicts} ${conflicts === 1 ? 'change needs' : 'changes need'} your decision`,
        waiting,
      };
    }
    return { kind: 'upToDate', lastSyncedAt: this.now().toISOString() };
  }

  private async run(): Promise<SyncStatus> {
    let offline = false;
    let problem: string | undefined;

    try {
      const blocked = new Set<string>();
      let sliceStart = performance.now();
      const entries = this.cache.outbox();
      const sent = new Set<number>();
      for (const entry of entries) {
        if (sent.has(entry.seq)) continue;
        // A long outbox is pushed in short slices, so the window can still repaint and answer clicks in between.
        if (performance.now() - sliceStart > sliceMs) {
          await new Promise<void>((resume) => setImmediate(resume));
          sliceStart = performance.now();
        }
        if (this.closing) break;
        const key = `${entry.table}:${entry.recordId}`;
        if (blocked.has(key)) continue;
        if (entry.state === 'conflict') {
          blocked.add(key);
          continue;
        }
        try {
          if (entry.op === 'create' && !this.needsPrepare(entry)) {
            // A run of new records goes in one request, so an import does not hit the shared database's request limit.
            const group = entries
              .filter(
                (e) =>
                  e.seq >= entry.seq &&
                  !sent.has(e.seq) &&
                  e.op === 'create' &&
                  e.table === entry.table &&
                  e.state !== 'conflict' &&
                  !blocked.has(`${e.table}:${e.recordId}`) &&
                  !this.needsPrepare(e),
              )
              .slice(0, this.adapter.createBatchSize);
            for (const e of group) sent.add(e.seq);
            try {
              await this.pushCreates(entry.table, group);
            } catch (err) {
              for (const e of group) blocked.add(`${e.table}:${e.recordId}`);
              // The entry the loop is on is recorded below, with the same message.
              for (const e of group)
                if (e.seq !== entry.seq)
                  this.cache.recordAttempt(e.seq, err instanceof Error ? err.message : 'Unknown error');
              throw err;
            }
          } else await this.push(entry);
        } catch (err) {
          if (err instanceof ConflictError) {
            this.cache.markConflict(entry.seq, err.stored as unknown as Record<string, unknown>);
            blocked.add(key);
            continue;
          }
          const message = err instanceof Error ? err.message : 'Unknown error';
          this.cache.recordAttempt(entry.seq, message);
          if (err instanceof OfflineError) {
            offline = true;
            break;
          }
          problem = message;
          blocked.add(key);
        }
      }
      if (!offline) await this.pull();
    } catch (err) {
      if (err instanceof OfflineError) offline = true;
      else problem = err instanceof Error ? err.message : 'Unknown error';
    }

    this.last = this.compute(problem, offline);
    return this.last;
  }

  private needsPrepare(entry: OutboxEntry): boolean {
    return !!this.opts.prepare && !!this.opts.needsPrepare?.(entry);
  }

  private async ready(entry: OutboxEntry): Promise<OutboxEntry> {
    return this.needsPrepare(entry) && this.opts.prepare ? this.opts.prepare(entry) : entry;
  }

  private async pushCreates(table: TableName, group: OutboxEntry[]): Promise<void> {
    const rows = group.map((e) => {
      const { version: _v, ...row } = e.payload;
      return row;
    });
    const results = await this.adapter.createMany(table, rows as never);
    this.cache.batch(() => {
      group.forEach((entry, i) => {
        const result = results[i];
        if (result) this.afterWrite(entry, result as never);
      });
    });
  }

  private async push(entry: OutboxEntry): Promise<void> {
    const { table, recordId } = entry;
    switch (entry.op) {
      case 'create': {
        const ready = await this.ready(entry);
        const { version: _v, ...row } = ready.payload;
        const result = await this.adapter.create(table, row as never);
        this.cache.batch(() => this.afterWrite(ready, result));
        return;
      }
      case 'update': {
        const ready = await this.ready(entry);
        const result = await this.adapter.update(table, ready.payload as never);
        this.cache.batch(() => this.afterWrite(ready, result));
        return;
      }
      case 'softDelete':
        await this.adapter.softDelete(table, recordId, String(entry.payload['by'] ?? ''));
        await this.opts.afterDelete?.(table, recordId);
        break;
      case 'restore':
        await this.adapter.restore(table, recordId);
        break;
    }
    this.cache.removeOutbox(entry.seq);
  }

  /**
   * Stores what the shared database returned. If the user edited the record while the push was in flight, the
   * newer values stay queued as an update on top of the version just written, so nothing is lost.
   */
  private afterWrite<K extends TableName>(entry: OutboxEntry, result: RecordByTable[K]): void {
    const fresh = this.cache.outboxEntry(entry.seq);
    if (fresh && !sameJson(fresh.payload, entry.payload)) {
      const local = this.cache.get(entry.table, entry.recordId);
      if (local) {
        const merged: Record<string, unknown> = {
          ...local,
          version: result.version,
          updatedAt: result.updatedAt,
        };
        if ('number' in result) merged['number'] = (result as unknown as { number: string }).number;
        this.cache.writeLocalCopy(entry.table, merged as unknown as BaseRecord);
        this.cache.replaceOutbox(entry.seq, 'update', {
          ...fresh.payload,
          version: result.version,
          number: merged['number'],
        });
        return;
      }
    }
    this.cache.putFromRemote(entry.table, result);
    this.cache.removeOutbox(entry.seq);
  }

  private async pull(): Promise<void> {
    for (const table of this.tables) {
      const cursor = this.cache.getCursor(table);
      const rows = await this.adapter.list(table, cursor ? { since: cursor } : {});
      let max = cursor;
      for (const row of rows) {
        // A record with an unsent local edit is left alone. A newer shared version shows up as a conflict when it is pushed.
        if (!this.cache.hasPending(table, row.id)) this.cache.putFromRemote(table, row);
        if (!max || row.updatedAt > max) max = row.updatedAt;
      }
      if (max) this.cache.setCursor(table, max);
    }
  }
}
