import type { BaseRecord, ComputerInfo, RecordByTable, Requirement, TableName } from '../../shared/types';
import { tableNames } from '../../shared/types';
import {
  ConflictError,
  NotFoundError,
  OfflineError,
  provisionalNumberPrefix,
  type ListOptions,
  type StorageAdapter,
} from './StorageAdapter';

type Row = BaseRecord & Record<string, unknown>;

/** In-memory shared database for tests and demo mode. Behaves like the Google Sheet adapter will. */
export class MemoryAdapter implements StorageAdapter {
  readonly kind = 'memory' as const;
  /** Small, so a long push never keeps the window waiting. */
  readonly createBatchSize = 5;
  private readonly tables = new Map<TableName, Map<string, Row>>();
  private readonly files = new Map<string, { data: Buffer; mime: string }>();
  private offline = false;
  private lastStamp = 0;
  private fileCounter = 0;

  /** Called after every change. Demo mode uses it to keep the fake shared database on disk between runs. */
  onChange: (() => void) | undefined;

  constructor(private readonly clock: () => Date = () => new Date()) {
    for (const t of tableNames) this.tables.set(t, new Map());
  }

  /** All rows, for saving to disk. */
  snapshot(): Record<string, Row[]> {
    const out: Record<string, unknown[]> = Object.fromEntries(
      [...this.tables].map(([name, rows]) => [name, [...rows.values()]]),
    );
    out['computers'] = [...this.computerRows.values()];
    return out as Record<string, Row[]>;
  }

  /** Loads rows saved by snapshot(). */
  restoreSnapshot(data: Record<string, Row[]>): void {
    for (const c of (data['computers'] ?? []) as unknown as ComputerInfo[]) this.computerRows.set(c.id, c);
    for (const name of tableNames) {
      const rows = data[name];
      if (!rows) continue;
      const t = this.table(name);
      t.clear();
      for (const row of rows) {
        t.set(row.id, row);
        this.lastStamp = Math.max(this.lastStamp, new Date(row.updatedAt).getTime());
      }
    }
  }

  /** Test helper: makes every call throw OfflineError, like a lost connection. */
  setOffline(value: boolean): void {
    this.offline = value;
  }

  /** Test helper: calls made while online. */
  calls = 0;

  private guard(): void {
    if (this.offline) throw new OfflineError();
    this.calls += 1;
  }

  /** Strictly increasing, so "changed since" never misses two writes in the same millisecond. */
  private stamp(): string {
    const now = this.clock().getTime();
    this.lastStamp = Math.max(now, this.lastStamp + 1);
    return new Date(this.lastStamp).toISOString();
  }

  private table(name: TableName): Map<string, Row> {
    const t = this.tables.get(name);
    if (!t) throw new Error(`Unknown table ${name}`);
    return t;
  }

  private nextRequirementNumber(): string {
    let max = 0;
    for (const row of this.table('requirements').values()) {
      const n = /^YR-(\d+)$/.exec(String(row['number']));
      if (n) max = Math.max(max, Number(n[1]));
    }
    return `YR-${String(max + 1).padStart(4, '0')}`;
  }

  async connect(): Promise<void> {
    this.guard();
  }

  async health(): Promise<{ ok: boolean; message?: string }> {
    return this.offline ? { ok: false, message: 'Offline' } : { ok: true };
  }

  async list<K extends TableName>(table: K, opts: ListOptions = {}): Promise<RecordByTable[K][]> {
    this.guard();
    const rows = [...this.table(table).values()].filter((r) => !opts.since || r.updatedAt > opts.since);
    rows.sort((a, b) => a.updatedAt.localeCompare(b.updatedAt));
    return structuredClone(rows) as unknown as RecordByTable[K][];
  }

  async get<K extends TableName>(table: K, id: string): Promise<RecordByTable[K] | null> {
    this.guard();
    const row = this.table(table).get(id);
    return row ? (structuredClone(row) as unknown as RecordByTable[K]) : null;
  }

  async create<K extends TableName>(
    table: K,
    row: Omit<RecordByTable[K], 'version'>,
  ): Promise<RecordByTable[K]> {
    this.guard();
    const t = this.table(table);
    const existing = t.get(row.id);
    if (existing) return structuredClone(existing) as unknown as RecordByTable[K];

    const stored: Row = { ...(structuredClone(row) as unknown as Row), version: 1, updatedAt: this.stamp() };
    if (table === 'requirements') {
      const req = stored as unknown as Requirement;
      if (req.number.startsWith(provisionalNumberPrefix)) req.number = this.nextRequirementNumber();
    }
    t.set(stored.id, stored);
    this.onChange?.();
    return structuredClone(stored) as unknown as RecordByTable[K];
  }

  async createMany<K extends TableName>(
    table: K,
    rows: readonly Omit<RecordByTable[K], 'version'>[],
  ): Promise<RecordByTable[K][]> {
    const out: RecordByTable[K][] = [];
    for (const row of rows) out.push(await this.create(table, row));
    return out;
  }

  private readonly computerRows = new Map<string, ComputerInfo>();

  async heartbeat(info: ComputerInfo): Promise<void> {
    this.guard();
    this.computerRows.set(info.id, structuredClone(info));
    this.onChange?.();
  }

  async computers(): Promise<ComputerInfo[]> {
    this.guard();
    return structuredClone([...this.computerRows.values()]);
  }

  async update<K extends TableName>(table: K, row: RecordByTable[K]): Promise<RecordByTable[K]> {
    this.guard();
    const t = this.table(table);
    const stored = t.get(row.id);
    if (!stored) throw new NotFoundError(table, row.id);
    if (stored.version > row.version) {
      throw new ConflictError(table, structuredClone(stored) as unknown as RecordByTable[K]);
    }
    const next: Row = {
      ...(structuredClone(row) as unknown as Row),
      version: stored.version + 1,
      updatedAt: this.stamp(),
    };
    // The record number is assigned by the shared database and never changes afterwards.
    if (table === 'requirements') next['number'] = stored['number'];
    t.set(next.id, next);
    this.onChange?.();
    return structuredClone(next) as unknown as RecordByTable[K];
  }

  async softDelete(table: TableName, id: string, by: string): Promise<void> {
    this.guard();
    const stored = this.table(table).get(id);
    if (!stored) throw new NotFoundError(table, id);
    if (stored.deletedAt) return;
    this.table(table).set(id, {
      ...stored,
      deletedAt: this.clock().toISOString(),
      deletedBy: by,
      version: stored.version + 1,
      updatedAt: this.stamp(),
    });
    this.onChange?.();
  }

  async restore(table: TableName, id: string): Promise<void> {
    this.guard();
    const stored = this.table(table).get(id);
    if (!stored) throw new NotFoundError(table, id);
    if (!stored.deletedAt) return;
    const { deletedAt: _a, deletedBy: _b, ...rest } = stored;
    this.table(table).set(id, { ...rest, version: stored.version + 1, updatedAt: this.stamp() } as Row);
    this.onChange?.();
  }

  async purge(table: TableName, id: string): Promise<void> {
    this.guard();
    this.table(table).delete(id);
    this.onChange?.();
  }

  async putFile(path: string, data: Buffer, mime: string): Promise<{ fileId: string }> {
    this.guard();
    this.fileCounter += 1;
    const fileId = `file-${this.fileCounter}:${path}`;
    this.files.set(fileId, { data: Buffer.from(data), mime });
    return { fileId };
  }

  async getFile(fileId: string): Promise<Buffer> {
    this.guard();
    const f = this.files.get(fileId);
    if (!f) throw new Error(`File ${fileId} not found`);
    return Buffer.from(f.data);
  }

  /** Test helper: the ids of the files that are stored. */
  fileIds(): string[] {
    return [...this.files.keys()];
  }

  async deleteFile(fileId: string): Promise<void> {
    this.guard();
    this.files.delete(fileId);
  }

  /** Test helper: another computer writes straight to the shared database. */
  async writeAsOtherComputer<K extends TableName>(
    table: K,
    row: RecordByTable[K],
  ): Promise<RecordByTable[K]> {
    const existing = this.table(table).get(row.id);
    return existing ? this.update(table, { ...row, version: existing.version }) : this.create(table, row);
  }

  /** Test helper: loads rows directly (used by demo seed). */
  async seed<K extends TableName>(table: K, rows: readonly RecordByTable[K][]): Promise<void> {
    for (const row of rows) {
      this.table(table).set(row.id, { ...(structuredClone(row) as unknown as Row), updatedAt: this.stamp() });
    }
    this.onChange?.();
  }
}
