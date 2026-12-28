import Database from 'better-sqlite3';
import type { MatchCard, NeedLine } from '../../shared/matches';
import type { StoredProperty } from '../../shared/properties';
import type { BaseRecord, RecordByTable, TableName } from '../../shared/types';

export type OutboxOp = 'create' | 'update' | 'softDelete' | 'restore';
export type OutboxState = 'pending' | 'conflict';

export interface OutboxEntry {
  seq: number;
  table: TableName;
  op: OutboxOp;
  recordId: string;
  /** Full row for create and update (update carries the base version). For softDelete: { by }. */
  payload: Record<string, unknown>;
  attempts: number;
  lastError: string | null;
  createdAt: string;
  state: OutboxState;
  /** The shared copy found when a push hit a conflict. */
  conflictRow: Record<string, unknown> | null;
}

/** When the rules last ran for one requirement, and what they ran against. */
export interface MatchRun {
  requirementId: string;
  checkedAt: string;
  /** The record's version and last change, so a local edit (which keeps the version) also makes the matches stale. */
  requirementStamp: string;
  propertiesStamp: string;
  checked: number;
  needLines: NeedLine[];
}

export interface DraftEntry {
  table: TableName;
  id: string;
  body: Record<string, unknown>;
  /** Version of the shared record when the draft began. 0 for a brand-new record. */
  baseVersion: number;
  startedAt: string;
  updatedAt: string;
}

const schema = `
create table if not exists records (
  tbl text not null, id text not null, version integer not null,
  updatedAt text not null, deletedAt text, body text not null,
  primary key (tbl, id)
);
create index if not exists records_by_updated on records (tbl, updatedAt);
create index if not exists records_by_deleted on records (tbl, deletedAt);

create table if not exists outbox (
  seq integer primary key autoincrement,
  tbl text not null, op text not null, recordId text not null, payload text not null,
  attempts integer not null default 0, lastError text, createdAt text not null,
  state text not null default 'pending', conflictRow text
);
create index if not exists outbox_by_record on outbox (recordId);

create table if not exists drafts (
  tbl text not null, id text not null, body text not null, baseVersion integer not null,
  startedAt text not null, updatedAt text not null,
  primary key (tbl, id)
);

create table if not exists meta (key text primary key, value text not null);

-- Property rows found in files (docs/05 section 2). Local to this PC. The path never leaves the main process.
create table if not exists properties (id text primary key, body text not null);

-- The Matches cache (docs/03). Local to this PC, safe to delete and rebuild. A wrong-match flag is kept across rebuilds.
create table if not exists match_runs (
  requirementId text primary key, checkedAt text not null, requirementStamp text not null,
  propertiesStamp text not null, checked integer not null, needLines text not null
);
create table if not exists matches (
  requirementId text not null, targetId text not null, position integer not null,
  body text not null, wrong integer not null default 0,
  primary key (requirementId, targetId)
);
`;

interface RecordRow {
  body: string;
}
interface OutboxRow {
  seq: number;
  tbl: TableName;
  op: OutboxOp;
  recordId: string;
  payload: string;
  attempts: number;
  lastError: string | null;
  createdAt: string;
  state: OutboxState;
  conflictRow: string | null;
}
interface DraftRow {
  tbl: TableName;
  id: string;
  body: string;
  baseVersion: number;
  startedAt: string;
  updatedAt: string;
}

function toOutbox(r: OutboxRow): OutboxEntry {
  return {
    seq: r.seq,
    table: r.tbl,
    op: r.op,
    recordId: r.recordId,
    payload: JSON.parse(r.payload) as Record<string, unknown>,
    attempts: r.attempts,
    lastError: r.lastError,
    createdAt: r.createdAt,
    state: r.state,
    conflictRow: r.conflictRow ? (JSON.parse(r.conflictRow) as Record<string, unknown>) : null,
  };
}

/**
 * The SQLite mirror of the shared database, plus the offline outbox and local drafts (docs/04 section 4).
 * Screens always read from here, so they open fast and work offline.
 *
 * Version rule: a local edit keeps the version the user opened (the "base version"). The shared database
 * raises it by one when the edit is pushed. A record created on this PC has version 0 until it is shared.
 */
export class LocalCache {
  /**
   * Parsed rows kept in memory, one map per table, filled the first time a table is listed. Parsing 20,000 rows from
   * SQLite on every search took several hundred milliseconds, so lists read from here and every write updates it.
   */
  private readonly hot = new Map<TableName, Map<string, BaseRecord>>();

  private constructor(private readonly db: Database.Database) {}

  static open(path: string): LocalCache {
    const db = new Database(path);
    db.pragma('journal_mode = WAL');
    db.pragma('foreign_keys = ON');
    db.exec(schema);
    return new LocalCache(db);
  }

  /** Writes a consistent copy of the whole database to `path`. */
  async backupTo(path: string): Promise<void> {
    await this.db.backup(path);
  }

  close(): void {
    this.db.close();
  }

  // ---- records ----

  get<K extends TableName>(table: K, id: string): RecordByTable[K] | null {
    const row = this.db.prepare('select body from records where tbl = ? and id = ?').get(table, id) as
      RecordRow | undefined;
    return row ? (JSON.parse(row.body) as RecordByTable[K]) : null;
  }

  list<K extends TableName>(
    table: K,
    opts: { includeDeleted?: boolean; onlyDeleted?: boolean; unordered?: boolean } = {},
  ): RecordByTable[K][] {
    const rows: RecordByTable[K][] = [];
    for (const row of this.hotRows(table).values()) {
      const deleted = row.deletedAt !== undefined;
      if (opts.onlyDeleted ? deleted : opts.includeDeleted || !deleted) rows.push(row as RecordByTable[K]);
    }
    // Same order as the database query used to give: oldest change first. Callers that only look rows up skip it.
    if (opts.unordered) return rows;
    return rows.sort((a, b) => (a.updatedAt < b.updatedAt ? -1 : a.updatedAt > b.updatedAt ? 1 : 0));
  }

  private hotRows(table: TableName): Map<string, BaseRecord> {
    let map = this.hot.get(table);
    if (!map) {
      const rows = this.db
        .prepare('select body from records where tbl = ? order by rowid')
        .all(table) as RecordRow[];
      map = new Map();
      for (const r of rows) {
        const row = JSON.parse(r.body) as BaseRecord;
        map.set(row.id, row);
      }
      this.hot.set(table, map);
    }
    return map;
  }

  count(table: TableName): number {
    return (
      this.db.prepare('select count(*) as n from records where tbl = ? and deletedAt is null').get(table) as {
        n: number;
      }
    ).n;
  }

  private writeRecord(table: TableName, row: BaseRecord): void {
    this.db
      .prepare(
        `insert into records (tbl, id, version, updatedAt, deletedAt, body) values (?, ?, ?, ?, ?, ?)
         on conflict (tbl, id) do update set version = excluded.version, updatedAt = excluded.updatedAt,
           deletedAt = excluded.deletedAt, body = excluded.body`,
      )
      .run(table, row.id, row.version, row.updatedAt, row.deletedAt ?? null, JSON.stringify(row));
    this.hot.get(table)?.set(row.id, row);
  }

  /** Stores a row that came from the shared database. Does not touch the outbox. */
  putFromRemote(table: TableName, row: BaseRecord): void {
    this.writeRecord(table, row);
  }

  /** Updates the local copy only (no outbox entry). Used when rebasing an edit onto a newer shared version. */
  writeLocalCopy(table: TableName, row: BaseRecord): void {
    this.writeRecord(table, row);
  }

  removeRecord(table: TableName, id: string): void {
    this.db.prepare('delete from records where tbl = ? and id = ?').run(table, id);
    this.hot.get(table)?.delete(id);
  }

  /** Runs several writes as one SQLite transaction: one commit to disk instead of one per write. */
  batch<T>(work: () => T): T {
    return this.db.transaction(work)();
  }

  // ---- local writes (record + outbox in one transaction) ----

  /** Creates a record on this PC and queues it for the shared database. */
  createLocal<K extends TableName>(table: K, row: RecordByTable[K], now: string): void {
    this.db.transaction(() => {
      this.writeRecord(table, row);
      this.enqueue(table, 'create', row.id, row as unknown as Record<string, unknown>, now);
    })();
  }

  /** Saves an edit. `row.version` must be the version the user opened. */
  updateLocal<K extends TableName>(table: K, row: RecordByTable[K], now: string): void {
    this.db.transaction(() => {
      this.writeRecord(table, row);
      this.enqueue(table, 'update', row.id, row as unknown as Record<string, unknown>, now);
    })();
  }

  softDeleteLocal(table: TableName, id: string, by: string, now: string): void {
    this.db.transaction(() => {
      const row = this.get(table, id);
      if (!row) return;
      const next = { ...row, deletedAt: now, deletedBy: by };
      this.writeRecord(table, next);
      this.enqueue(table, 'softDelete', id, { by, at: now }, now);
    })();
  }

  restoreLocal(table: TableName, id: string, now: string): void {
    this.db.transaction(() => {
      const row = this.get(table, id);
      if (!row) return;
      const { deletedAt: _a, deletedBy: _b, ...rest } = row;
      this.writeRecord(table, rest as BaseRecord);
      this.enqueue(table, 'restore', id, {}, now);
    })();
  }

  // ---- outbox ----

  /**
   * Adds an operation. Edits to a record that has not been shared yet, or whose last queued edit has not been
   * pushed, are merged into that entry, so one push carries the latest values and keeps the first base version.
   */
  private enqueue(
    table: TableName,
    op: OutboxOp,
    recordId: string,
    payload: Record<string, unknown>,
    now: string,
  ): void {
    const last = this.db
      .prepare('select * from outbox where recordId = ? and tbl = ? order by seq desc limit 1')
      .get(recordId, table) as OutboxRow | undefined;

    if (last && (last.op === 'create' || last.op === 'update')) {
      const lastPayload = JSON.parse(last.payload) as Record<string, unknown>;
      let merged: Record<string, unknown> | null = null;
      if (op === 'update') merged = { ...payload, version: lastPayload['version'] };
      if (op === 'softDelete' && last.op === 'create') {
        merged = { ...lastPayload, deletedAt: payload['at'], deletedBy: payload['by'] };
      }
      if (op === 'restore' && last.op === 'create') {
        const { deletedAt: _a, deletedBy: _b, ...rest } = lastPayload;
        merged = rest;
      }
      if (merged) {
        this.db.prepare('update outbox set payload = ? where seq = ?').run(JSON.stringify(merged), last.seq);
        return;
      }
    }
    this.db
      .prepare('insert into outbox (tbl, op, recordId, payload, createdAt) values (?, ?, ?, ?, ?)')
      .run(table, op, recordId, JSON.stringify(payload), now);
  }

  outbox(): OutboxEntry[] {
    return (this.db.prepare('select * from outbox order by seq').all() as OutboxRow[]).map(toOutbox);
  }

  outboxEntry(seq: number): OutboxEntry | null {
    const r = this.db.prepare('select * from outbox where seq = ?').get(seq) as OutboxRow | undefined;
    return r ? toOutbox(r) : null;
  }

  outboxCount(): number {
    return (this.db.prepare('select count(*) as n from outbox').get() as { n: number }).n;
  }

  hasPending(table: TableName, recordId: string): boolean {
    return !!this.db.prepare('select 1 from outbox where tbl = ? and recordId = ?').get(table, recordId);
  }

  /** The queued entry for one record, if any. The most recent one when there are several. */
  pendingEntry(table: TableName, recordId: string): OutboxEntry | null {
    const r = this.db
      .prepare('select * from outbox where tbl = ? and recordId = ? order by seq desc limit 1')
      .get(table, recordId) as OutboxRow | undefined;
    return r ? toOutbox(r) : null;
  }

  removeOutbox(seq: number): void {
    this.db.prepare('delete from outbox where seq = ?').run(seq);
  }

  recordAttempt(seq: number, error: string): void {
    this.db.prepare('update outbox set attempts = attempts + 1, lastError = ? where seq = ?').run(error, seq);
  }

  markConflict(seq: number, stored: Record<string, unknown>): void {
    this.db
      .prepare("update outbox set state = 'conflict', conflictRow = ? where seq = ?")
      .run(JSON.stringify(stored), seq);
  }

  /** Changes what an entry will push (used when an edit arrives while its push is in flight). */
  replaceOutbox(seq: number, op: OutboxOp, payload: Record<string, unknown>): void {
    this.db
      .prepare('update outbox set op = ?, payload = ? where seq = ?')
      .run(op, JSON.stringify(payload), seq);
  }

  /** Re-queues a conflicted edit on top of the stored version ("Keep mine"). */
  rebaseOutbox(seq: number, payload: Record<string, unknown>): void {
    this.db
      .prepare(
        "update outbox set state = 'pending', conflictRow = null, lastError = null, payload = ? where seq = ?",
      )
      .run(JSON.stringify(payload), seq);
  }

  // ---- drafts (Save keeps these on this PC; Save changes writes to the shared database) ----

  saveDraft(
    table: TableName,
    id: string,
    body: Record<string, unknown>,
    baseVersion: number,
    now: string,
  ): void {
    const existing = this.getDraft(table, id);
    this.db
      .prepare(
        `insert into drafts (tbl, id, body, baseVersion, startedAt, updatedAt) values (?, ?, ?, ?, ?, ?)
         on conflict (tbl, id) do update set body = excluded.body, updatedAt = excluded.updatedAt`,
      )
      .run(
        table,
        id,
        JSON.stringify(body),
        existing?.baseVersion ?? baseVersion,
        existing?.startedAt ?? now,
        now,
      );
  }

  getDraft(table: TableName, id: string): DraftEntry | null {
    const r = this.db.prepare('select * from drafts where tbl = ? and id = ?').get(table, id) as
      DraftRow | undefined;
    return r
      ? {
          table: r.tbl,
          id: r.id,
          body: JSON.parse(r.body) as Record<string, unknown>,
          baseVersion: r.baseVersion,
          startedAt: r.startedAt,
          updatedAt: r.updatedAt,
        }
      : null;
  }

  listDrafts(table: TableName): DraftEntry[] {
    return (
      this.db.prepare('select * from drafts where tbl = ? order by updatedAt desc').all(table) as DraftRow[]
    ).map((r) => ({
      table: r.tbl,
      id: r.id,
      body: JSON.parse(r.body) as Record<string, unknown>,
      baseVersion: r.baseVersion,
      startedAt: r.startedAt,
      updatedAt: r.updatedAt,
    }));
  }

  deleteDraft(table: TableName, id: string): void {
    this.db.prepare('delete from drafts where tbl = ? and id = ?').run(table, id);
  }

  // ---- sync cursor ----

  getCursor(table: TableName): string | undefined {
    const r = this.db.prepare('select value from meta where key = ?').get(`cursor:${table}`) as
      { value: string } | undefined;
    return r?.value;
  }

  setCursor(table: TableName, value: string): void {
    this.db
      .prepare(
        'insert into meta (key, value) values (?, ?) on conflict (key) do update set value = excluded.value',
      )
      .run(`cursor:${table}`, value);
  }

  getMeta(key: string): string | undefined {
    return (this.db.prepare('select value from meta where key = ?').get(key) as { value: string } | undefined)
      ?.value;
  }

  setMeta(key: string, value: string): void {
    this.db
      .prepare(
        'insert into meta (key, value) values (?, ?) on conflict (key) do update set value = excluded.value',
      )
      .run(key, value);
  }

  // ---- properties and the Matches cache (both local to this PC) ----

  /** Changes every time the property rows are replaced, so saved matches know they are out of date. */
  propertiesStamp(): string {
    return this.getMeta('propertiesStamp') ?? '';
  }

  propertyCount(): number {
    return (this.db.prepare('select count(*) as n from properties').get() as { n: number }).n;
  }

  listProperties(): StoredProperty[] {
    return (this.db.prepare('select body from properties order by rowid').all() as RecordRow[]).map(
      (r) => JSON.parse(r.body) as StoredProperty,
    );
  }

  getProperty(id: string): StoredProperty | null {
    const row = this.db.prepare('select body from properties where id = ?').get(id) as RecordRow | undefined;
    return row ? (JSON.parse(row.body) as StoredProperty) : null;
  }

  /** Swaps all property rows in one step. The indexer (phase 9) and demo mode use it. */
  replaceProperties(rows: readonly StoredProperty[], stamp: string): void {
    const write = this.db.transaction(() => {
      this.db.prepare('delete from properties').run();
      const insert = this.db.prepare('insert into properties (id, body) values (?, ?)');
      for (const row of rows) insert.run(row.id, JSON.stringify(row));
      this.setMeta('propertiesStamp', stamp);
    });
    write();
  }

  getMatchRun(requirementId: string): MatchRun | null {
    const r = this.db.prepare('select * from match_runs where requirementId = ?').get(requirementId) as
      (Omit<MatchRun, 'needLines'> & { needLines: string }) | undefined;
    return r ? { ...r, needLines: JSON.parse(r.needLines) as NeedLine[] } : null;
  }

  /** The matches that are not marked wrong, best first. */
  getMatches(requirementId: string): MatchCard[] {
    return (
      this.db
        .prepare('select body from matches where requirementId = ? and wrong = 0 order by position')
        .all(requirementId) as RecordRow[]
    ).map((r) => JSON.parse(r.body) as MatchCard);
  }

  wrongTargets(requirementId: string): Set<string> {
    const rows = this.db
      .prepare('select targetId from matches where requirementId = ? and wrong = 1')
      .all(requirementId) as { targetId: string }[];
    return new Set(rows.map((r) => r.targetId));
  }

  /** Replaces the saved matches for one requirement. Rows marked wrong stay, so the next run still leaves them out. */
  saveMatches(run: MatchRun, cards: readonly MatchCard[]): void {
    const write = this.db.transaction(() => {
      this.db.prepare('delete from matches where requirementId = ? and wrong = 0').run(run.requirementId);
      const insert = this.db.prepare(
        'insert or ignore into matches (requirementId, targetId, position, body, wrong) values (?, ?, ?, ?, 0)',
      );
      cards.forEach((c, i) => insert.run(run.requirementId, c.targetId, i, JSON.stringify(c)));
      this.db
        .prepare(
          `insert into match_runs (requirementId, checkedAt, requirementStamp, propertiesStamp, checked, needLines)
           values (?, ?, ?, ?, ?, ?)
           on conflict (requirementId) do update set checkedAt = excluded.checkedAt,
             requirementStamp = excluded.requirementStamp, propertiesStamp = excluded.propertiesStamp,
             checked = excluded.checked, needLines = excluded.needLines`,
        )
        .run(
          run.requirementId,
          run.checkedAt,
          run.requirementStamp,
          run.propertiesStamp,
          run.checked,
          JSON.stringify(run.needLines),
        );
    });
    write();
  }

  /** Brings back every match marked wrong for one requirement. */
  clearWrong(requirementId: string): void {
    this.db.prepare('update matches set wrong = 0 where requirementId = ?').run(requirementId);
  }

  /** Marks one saved match wrong or not. Returns false when there is no such saved match. */
  setMatchWrong(requirementId: string, targetId: string, wrong: boolean): boolean {
    return (
      this.db
        .prepare('update matches set wrong = ? where requirementId = ? and targetId = ?')
        .run(wrong ? 1 : 0, requirementId, targetId).changes > 0
    );
  }
}
