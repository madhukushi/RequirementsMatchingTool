import type { BaseRecord, ComputerInfo, RecordByTable, TableName } from '../../shared/types';

/** The stored copy has a higher version than the one sent. Carries the stored row so the user can choose. */
export class ConflictError<T extends BaseRecord = BaseRecord> extends Error {
  readonly code = 'CONFLICT';
  constructor(
    readonly table: TableName,
    readonly stored: T,
  ) {
    super(`Conflict on ${table} ${stored.id}: stored version is ${stored.version}`);
    this.name = 'ConflictError';
  }
}

/** The shared database cannot be reached. The edit stays in the outbox and is retried. */
export class OfflineError extends Error {
  readonly code = 'OFFLINE';
  constructor(message = 'The shared database is not reachable') {
    super(message);
    this.name = 'OfflineError';
  }
}

export class NotFoundError extends Error {
  readonly code = 'NOT_FOUND';
  constructor(table: TableName, id: string) {
    super(`${table} ${id} was not found in the shared database`);
    this.name = 'NotFoundError';
  }
}

export interface ListOptions {
  /** Only rows changed after this time (ISO 8601, exclusive). Deleted rows are included so deletes reach every PC. */
  since?: string;
}

/**
 * The one door to shared storage (docs/04 section 4). Screens never call Google, OneDrive or the file system.
 * The first real adapter is Google Sheets (phase 10). MemoryAdapter is used for tests and demo mode.
 */
export interface StorageAdapter {
  readonly kind: 'memory' | 'googleSheet' | 'googleDrive' | 'oneDrive';
  /** A link another computer can use to join this shared store, when the provider has one. */
  readonly sharedUrl?: string;
  /** Most rows `createMany` should get at once. Every row costs a request for a network store, but only time for a local one. */
  readonly createBatchSize: number;
  connect(): Promise<void>;
  health(): Promise<{ ok: boolean; message?: string }>;

  list<K extends TableName>(table: K, opts?: ListOptions): Promise<RecordByTable[K][]>;
  get<K extends TableName>(table: K, id: string): Promise<RecordByTable[K] | null>;
  /**
   * Writes a new row at version 1. Creating an id that already exists returns the stored row, so a retry after a
   * dropped connection is safe. For requirements the adapter replaces a provisional number (YR-new-...) with the next real one.
   */
  create<K extends TableName>(table: K, row: Omit<RecordByTable[K], 'version'>): Promise<RecordByTable[K]>;
  /** `row.version` is the version the user opened. Throws ConflictError if the stored version is higher. Returns the row at version + 1. */
  update<K extends TableName>(table: K, row: RecordByTable[K]): Promise<RecordByTable[K]>;
  /**
   * Writes many new rows in one request, in order. The result has one stored row for each input row. Used when
   * the outbox holds a long run of creates (an Excel import), so the shared database's request limit is not hit.
   */
  createMany<K extends TableName>(
    table: K,
    rows: readonly Omit<RecordByTable[K], 'version'>[],
  ): Promise<RecordByTable[K][]>;
  softDelete(table: TableName, id: string, by: string): Promise<void>;
  restore(table: TableName, id: string): Promise<void>;
  /** Removes a row for good. Only the 30-day purge uses this. */
  purge(table: TableName, id: string): Promise<void>;

  /** Records that this computer is using the shared database, for the Files and sync screen. */
  heartbeat(info: ComputerInfo): Promise<void>;
  computers(): Promise<ComputerInfo[]>;

  putFile(path: string, data: Buffer, mime: string): Promise<{ fileId: string }>;
  getFile(fileId: string): Promise<Buffer>;
  deleteFile(fileId: string): Promise<void>;
}

export { provisionalNumberPrefix } from '../../shared/recordNumber';
