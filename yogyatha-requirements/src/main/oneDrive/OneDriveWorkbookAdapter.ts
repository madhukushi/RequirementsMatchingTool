import { randomUUID } from 'node:crypto';
import ExcelJS from 'exceljs';
import type { BaseRecord, ComputerInfo, RecordByTable, Requirement, TableName } from '../../shared/types';
import { tableNames } from '../../shared/types';
import {
  ConflictError,
  NotFoundError,
  provisionalNumberPrefix,
  type ListOptions,
  type StorageAdapter,
} from '../storage/StorageAdapter';
import { OneDriveApiError, OneDriveHttp } from './OneDriveHttp';

type Row = BaseRecord & Record<string, unknown>;

const recordSheets: Record<TableName, string> = {
  requirements: 'Requirements',
  callNotes: 'CallNotes',
  photos: 'Photos',
  formConfig: 'FormConfig',
  lists: 'Lists',
  listOptions: 'ListOptions',
  users: 'Users',
  auditLog: 'AuditLog',
};
const baseColumns = ['id', 'version', 'createdAt', 'updatedAt', 'updatedBy', 'deletedAt', 'deletedBy'];
const recordColumns: Record<TableName, string[]> = {
  requirements: [
    'number',
    'createdBy',
    'party',
    'name',
    'locationText',
    'locationId',
    'gpsUrl',
    'builderText',
    'builderId',
    'contact',
    'altContact',
    'stage',
    'waitingOn',
    'handledBy',
    'data',
    'formVersion',
    'followUpOn',
    'importId',
    'importFile',
  ],
  callNotes: ['requirementId', 'callWith', 'body', 'notedAt'],
  photos: ['requirementId', 'caption', 'driveFileId', 'thumbDriveFileId', 'position'],
  formConfig: ['party', 'published', 'draft', 'publishedAt', 'publishedBy'],
  lists: ['key', 'name', 'allowNew', 'mode'],
  listOptions: ['listKey', 'label', 'value', 'position', 'status', 'aliases', 'meta'],
  users: ['name', 'team', 'role', 'email', 'active'],
  auditLog: ['at', 'userId', 'computerId', 'action', 'entity', 'entityId', 'summary'],
};
const computerSheet = 'Computers';
const computerColumns = [
  'id',
  'name',
  'userEmail',
  'lastSeen',
  'appVersion',
  'folders',
  'fileTypes',
  'fileCount',
];
const fileSheet = 'Files';
const fileColumns = ['id', 'path', 'mime', 'size', 'chunkIndex', 'data'];
const jsonColumns = new Set(['data', 'published', 'draft', 'aliases', 'meta', 'folders', 'fileTypes']);
const booleanColumns = new Set(['active', 'allowNew']);
const numberColumns = new Set(['version', 'position', 'formVersion', 'fileCount', 'size', 'chunkIndex']);
const binaryChunkChars = 24_000;
const overlapMs = 5 * 60_000;

export interface OneDriveWorkbookOptions {
  http: OneDriveHttp;
  /** Workbook item id is preferred when the shared workbook already exists. */
  workbookItemId?: string;
  /** Path relative to the signed-in user's OneDrive root; used to find or initialize the workbook. */
  workbookPath?: string;
  /** Optional OneDrive/SharePoint drive containing the item or path. */
  driveId?: string;
  clock?: () => Date;
}

export class OneDriveWorkbookConflictError extends Error {
  readonly code = 'CONFLICT';
  constructor() {
    super('The shared OneDrive workbook changed while saving. The change was not written; retry or refresh.');
    this.name = 'OneDriveWorkbookConflictError';
  }
}

interface DriveItem {
  id: string;
  eTag?: string;
}

interface WorkbookSnapshot {
  workbook: ExcelJS.Workbook;
  item: DriveItem;
  etag: string;
}

interface Change<T> {
  value: T;
  dirty: boolean;
}

/** Record tables, computers, and binary payload chunks are stored in one shared .xlsx file on OneDrive. */
export class OneDriveAdapter implements StorageAdapter {
  readonly kind = 'oneDrive' as const;
  readonly createBatchSize = 50;
  private readonly clock: () => Date;
  private readonly overlapMs = overlapMs;
  private lastStamp = 0;
  private itemId?: string;

  constructor(private readonly o: OneDriveWorkbookOptions) {
    if (!o.workbookItemId && !o.workbookPath) {
      throw new Error('A OneDrive workbook item id or root-relative path is required.');
    }
    this.itemId = o.workbookItemId;
    this.clock = o.clock ?? (() => new Date());
  }

  get workbookItemId(): string | undefined {
    return this.itemId;
  }

  async connect(): Promise<void> {
    await this.loadSnapshot();
  }

  async health(): Promise<{ ok: boolean; message?: string }> {
    try {
      await this.loadSnapshot();
      return { ok: true };
    } catch (err) {
      return { ok: false, message: err instanceof Error ? err.message : 'OneDrive is not reachable.' };
    }
  }

  async isEmpty(): Promise<boolean> {
    const { workbook } = await this.loadSnapshot();
    const hasRecords = tableNames.some(
      (table) => this.readRows(workbook, recordSheets[table]).size > 0,
    );
    return (
      !hasRecords &&
      this.readRows(workbook, computerSheet).size === 0 &&
      this.readRows(workbook, fileSheet).size === 0
    );
  }

  async list<K extends TableName>(table: K, opts: ListOptions = {}): Promise<RecordByTable[K][]> {
    const snapshot = await this.loadSnapshot();
    const rows = this.readRows(snapshot.workbook, recordSheets[table]);
    const floor = opts.since ? new Date(new Date(opts.since).getTime() - this.overlapMs).toISOString() : '';
    return [...rows.values()]
      .filter((row) => !floor || String(row.updatedAt ?? '') > floor)
      .sort((a, b) => String(a.updatedAt ?? '').localeCompare(String(b.updatedAt ?? '')))
      .map((row) => this.clone<RecordByTable[K]>(row));
  }

  async get<K extends TableName>(table: K, id: string): Promise<RecordByTable[K] | null> {
    const snapshot = await this.loadSnapshot();
    const row = this.readRows(snapshot.workbook, recordSheets[table]).get(id);
    return row ? this.clone<RecordByTable[K]>(row) : null;
  }

  async create<K extends TableName>(
    table: K,
    row: Omit<RecordByTable[K], 'version'>,
  ): Promise<RecordByTable[K]> {
    const [stored] = await this.createMany(table, [row]);
    if (!stored) throw new Error('The row was not saved.');
    return stored;
  }

  async createMany<K extends TableName>(
    table: K,
    rows: readonly Omit<RecordByTable[K], 'version'>[],
  ): Promise<RecordByTable[K][]> {
    const results = await this.changeWorkbook((workbook) => {
      const sheetName = recordSheets[table];
      const sheet = this.ensureSheet(workbook, sheetName, [...baseColumns, ...recordColumns[table]]);
      const storedRows = this.readRows(workbook, sheetName);
      let nextNumber = table === 'requirements' ? this.nextRequirementNumber(storedRows) : 0;
      const resultsForCall: Row[] = [];
      const added: Row[] = [];
      for (const input of rows) {
        const existing = storedRows.get(input.id);
        if (existing) {
          resultsForCall.push(existing);
          continue;
        }
        const stored = {
          ...(structuredClone(input) as unknown as Row),
          version: 1,
          updatedAt: this.stamp(),
        };
        if (table === 'requirements') {
          const requirement = stored as unknown as Requirement;
          if (requirement.number.startsWith(provisionalNumberPrefix)) {
            nextNumber += 1;
            requirement.number = `YR-${String(nextNumber).padStart(4, '0')}`;
          }
        }
        storedRows.set(stored.id, stored);
        added.push(stored);
        resultsForCall.push(stored);
      }
      if (added.length) {
        this.appendRows(sheet, added);
        return { value: resultsForCall, dirty: true };
      }
      return { value: resultsForCall, dirty: false };
    });
    return results.map((row) => this.clone<RecordByTable[K]>(row));
  }

  async update<K extends TableName>(table: K, row: RecordByTable[K]): Promise<RecordByTable[K]> {
    const saved = await this.changeWorkbook((workbook) => {
      const sheet = this.ensureSheet(workbook, recordSheets[table], [
        ...baseColumns,
        ...recordColumns[table],
      ]);
      const rows = this.readRows(workbook, recordSheets[table]);
      const stored = rows.get(row.id);
      if (!stored) throw new NotFoundError(table, row.id);
      if (stored.version > row.version) {
        throw new ConflictError(table, this.clone<RecordByTable[K]>(stored));
      }
      const next: Row = {
        ...(structuredClone(row) as unknown as Row),
        version: stored.version + 1,
        updatedAt: this.stamp(),
      };
      if (table === 'requirements') next['number'] = stored['number'];
      this.writeRow(sheet, rows, next);
      return { value: next, dirty: true };
    });
    return this.clone<RecordByTable[K]>(saved);
  }

  async softDelete(table: TableName, id: string, by: string): Promise<void> {
    await this.mutateRecord(table, id, (row) =>
      row.deletedAt ? null : { ...row, deletedAt: this.clock().toISOString(), deletedBy: by },
    );
  }

  async restore(table: TableName, id: string): Promise<void> {
    await this.mutateRecord(table, id, (row) => {
      if (!row.deletedAt) return null;
      const { deletedAt: _deletedAt, deletedBy: _deletedBy, ...rest } = row;
      return rest as Row;
    });
  }

  async purge(table: TableName, id: string): Promise<void> {
    await this.changeWorkbook((workbook) => {
      const sheet = this.ensureSheet(workbook, recordSheets[table], [
        ...baseColumns,
        ...recordColumns[table],
      ]);
      const rowNumber = this.findRowNumber(sheet, id);
      if (!rowNumber) return { value: undefined, dirty: false };
      sheet.spliceRows(rowNumber, 1);
      return { value: undefined, dirty: true };
    });
  }

  async heartbeat(info: ComputerInfo): Promise<void> {
    await this.changeWorkbook((workbook) => {
      const sheet = this.ensureSheet(workbook, computerSheet, computerColumns);
      const rowNumber = this.findRowNumber(sheet, info.id);
      this.writeObjectRow(sheet, rowNumber ?? sheet.rowCount + 1, computerColumns, info as unknown as Row);
      return { value: undefined, dirty: true };
    });
  }

  async computers(): Promise<ComputerInfo[]> {
    const snapshot = await this.loadSnapshot();
    return Array.from(this.readRows(snapshot.workbook, computerSheet).values()).map((row) =>
      this.clone<ComputerInfo>(row),
    );
  }

  async putFile(path: string, data: Buffer, mime: string): Promise<{ fileId: string }> {
    const fileId = randomUUID();
    const encoded = data.toString('base64');
    const chunks: string[] = [];
    for (let offset = 0; offset < encoded.length; offset += binaryChunkChars) {
      chunks.push(encoded.slice(offset, offset + binaryChunkChars));
    }
    if (chunks.length === 0) chunks.push('');
    await this.changeWorkbook((workbook) => {
      const sheet = this.ensureSheet(workbook, fileSheet, fileColumns);
      chunks.forEach((chunk, chunkIndex) => {
        this.writeObjectRow(sheet, sheet.rowCount + 1, fileColumns, {
          id: fileId,
          path,
          mime,
          size: data.length,
          chunkIndex,
          data: chunk,
        });
      });
      return { value: undefined, dirty: true };
    });
    return { fileId };
  }

  async getFile(fileId: string): Promise<Buffer> {
    const snapshot = await this.loadSnapshot();
    const sheet = snapshot.workbook.getWorksheet(fileSheet);
    if (!sheet) throw new Error(`File ${fileId} was not found in the shared workbook.`);
    const headers = this.headers(sheet);
    const chunks: Row[] = [];
    for (let rowNumber = 2; rowNumber <= sheet.rowCount; rowNumber++) {
      const row: Record<string, unknown> = {};
      headers.forEach((header, index) => {
        if (header) row[header] = this.decodeCell(header, sheet.getRow(rowNumber).getCell(index + 1).value);
      });
      if (row['id'] === fileId) chunks.push(row as Row);
    }
    chunks.sort((a, b) => Number(a.chunkIndex) - Number(b.chunkIndex));
    if (!chunks.length) throw new Error(`File ${fileId} was not found in the shared workbook.`);
    const expectedSize = Number(chunks[0]?.size);
    const data = Buffer.from(chunks.map((row) => String(row.data ?? '')).join(''), 'base64');
    if (Number.isFinite(expectedSize) && data.length !== expectedSize) {
      throw new Error(`File ${fileId} is incomplete in the shared workbook.`);
    }
    return data;
  }

  async deleteFile(fileId: string): Promise<void> {
    await this.changeWorkbook((workbook) => {
      const sheet = this.ensureSheet(workbook, fileSheet, fileColumns);
      const deleteRows: number[] = [];
      const idColumn = this.headers(sheet).indexOf('id') + 1;
      for (let rowNumber = 2; rowNumber <= sheet.rowCount; rowNumber++) {
        if (String(this.cellValue(sheet.getRow(rowNumber).getCell(idColumn).value) ?? '') === fileId) {
          deleteRows.push(rowNumber);
        }
      }
      if (!deleteRows.length) return { value: undefined, dirty: false };
      for (const rowNumber of deleteRows.reverse()) sheet.spliceRows(rowNumber, 1);
      return { value: undefined, dirty: true };
    });
  }

  private async mutateRecord(table: TableName, id: string, change: (row: Row) => Row | null): Promise<void> {
    await this.changeWorkbook((workbook) => {
      const sheet = this.ensureSheet(workbook, recordSheets[table], [
        ...baseColumns,
        ...recordColumns[table],
      ]);
      const rows = this.readRows(workbook, recordSheets[table]);
      const stored = rows.get(id);
      if (!stored) throw new NotFoundError(table, id);
      const next = change(stored);
      if (!next) return { value: undefined, dirty: false };
      next.version = stored.version + 1;
      next.updatedAt = this.stamp();
      this.writeRow(sheet, rows, next);
      return { value: undefined, dirty: true };
    });
  }

  private async changeWorkbook<T>(change: (workbook: ExcelJS.Workbook) => Change<T>): Promise<T> {
    for (let attempt = 0; attempt < 3; attempt++) {
      const snapshot = await this.loadSnapshot();
      const changed = change(snapshot.workbook);
      if (!changed.dirty) return changed.value;

      const latest = await this.getItem(snapshot.item.id);
      if (latest.eTag && latest.eTag !== snapshot.etag) continue;
      if (!latest.eTag) throw new Error('OneDrive did not provide a workbook version for safe updates.');

      const output = Buffer.from(await snapshot.workbook.xlsx.writeBuffer());
      try {
        await this.o.http.request('PUT', this.contentUrl(snapshot.item.id), new Uint8Array(output), {
          'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'if-match': snapshot.etag,
        });
        this.itemId = snapshot.item.id;
        return changed.value;
      } catch (err) {
        if (err instanceof OneDriveApiError && err.status === 412) continue;
        throw err;
      }
    }
    throw new OneDriveWorkbookConflictError();
  }

  private async loadSnapshot(): Promise<WorkbookSnapshot> {
    for (let attempt = 0; attempt < 3; attempt++) {
      let item: DriveItem;
      try {
        item = await this.getItem();
      } catch (err) {
        if (!(err instanceof OneDriveApiError && err.status === 404) || !this.o.workbookPath) throw err;
        const workbook = this.newWorkbook();
        const output = Buffer.from(await workbook.xlsx.writeBuffer());
        try {
          const response = await this.o.http.request('PUT', this.pathContentUrl(), new Uint8Array(output), {
            'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            'if-none-match': '*',
          });
          const made = (await response.json()) as DriveItem;
          if (!made.id)
            throw new Error('OneDrive did not return the new workbook id.', { cause: err });
          this.itemId = made.id;
          const fresh = await this.getItem();
          return { workbook, item: fresh, etag: this.requireEtag(fresh) };
        } catch (createError) {
          if (createError instanceof OneDriveApiError && createError.status === 412) continue;
          throw createError;
        }
      }

      if (!item.eTag) throw new Error('OneDrive did not provide a workbook version.');
      const response = await this.o.http.request('GET', this.contentUrl(item.id));
      const contents = Buffer.from(await response.arrayBuffer());
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(contents as never);
      const after = await this.getItem(item.id);
      const etag = this.requireEtag(after);
      if (etag !== item.eTag) continue;
      this.updateStampFromWorkbook(workbook);
      return { workbook, item, etag };
    }

    throw new OneDriveWorkbookConflictError();
  }

  private async getItem(id = this.itemId): Promise<DriveItem> {
    const url = id
      ? `${this.driveBase()}/items/${encodeURIComponent(id)}?$select=id,eTag`
      : `${this.pathItemUrl()}?$select=id,eTag`;
    const item = await this.o.http.json<DriveItem>('GET', url);
    if (!item.id) throw new Error('OneDrive did not identify the shared workbook.');
    if (!id) this.itemId = item.id;
    return item;
  }

  private requireEtag(item: DriveItem): string {
    if (!item.eTag) throw new Error('OneDrive did not provide a workbook version.');
    return item.eTag;
  }

  private pathItemUrl(): string {
    return `${this.driveBase()}/root:/${this.encodedPath()}`;
  }

  private pathContentUrl(): string {
    return `${this.pathItemUrl()}:/content`;
  }

  private contentUrl(id: string): string {
    return `${this.driveBase()}/items/${encodeURIComponent(id)}/content`;
  }

  private driveBase(): string {
    return this.o.driveId
      ? `${this.o.http.graphBase}/drives/${encodeURIComponent(this.o.driveId)}`
      : `${this.o.http.graphBase}/me/drive`;
  }

  private encodedPath(): string {
    return (this.o.workbookPath ?? '')
      .split(/[\\/]/)
      .filter(Boolean)
      .map((part) => encodeURIComponent(part))
      .join('/');
  }

  private newWorkbook(): ExcelJS.Workbook {
    const workbook = new ExcelJS.Workbook();
    for (const table of tableNames) {
      this.ensureSheet(workbook, recordSheets[table], [...baseColumns, ...recordColumns[table]]);
    }
    this.ensureSheet(workbook, computerSheet, computerColumns);
    this.ensureSheet(workbook, fileSheet, fileColumns);
    return workbook;
  }

  private ensureSheet(
    workbook: ExcelJS.Workbook,
    name: string,
    headers: readonly string[],
  ): ExcelJS.Worksheet {
    const sheet = workbook.getWorksheet(name) ?? workbook.addWorksheet(name);
    if (sheet.rowCount === 0 || !sheet.getRow(1).getCell(1).value) {
      sheet.getRow(1).values = [...headers];
      return sheet;
    }
    const existing = this.headers(sheet);
    const appended = headers.filter((header) => !existing.includes(header));
    if (appended.length) {
      const row = sheet.getRow(1);
      appended.forEach((header) => (row.getCell(row.cellCount + 1).value = header));
    }
    return sheet;
  }

  private headers(sheet: ExcelJS.Worksheet): string[] {
    const headers: string[] = [];
    const headerRow = sheet.getRow(1);
    for (let column = 1; column <= headerRow.cellCount; column++) {
      const value = this.cellValue(headerRow.getCell(column).value);
      headers.push(value === undefined ? '' : String(value));
    }
    while (headers.length && !headers[headers.length - 1]) headers.pop();
    return headers;
  }

  private readRows(workbook: ExcelJS.Workbook, name: string): Map<string, Row> {
    const sheet = workbook.getWorksheet(name) ?? this.ensureSheet(workbook, name, []);
    const headers = this.headers(sheet);
    const rows = new Map<string, Row>();
    for (let rowNumber = 2; rowNumber <= sheet.rowCount; rowNumber++) {
      const row: Record<string, unknown> = {};
      headers.forEach((header, index) => {
        if (!header) return;
        const value = this.decodeCell(header, sheet.getRow(rowNumber).getCell(index + 1).value);
        if (value !== undefined) row[header] = value;
      });
      if (typeof row['id'] === 'string' && row['id']) rows.set(row['id'], row as Row);
    }
    return rows;
  }

  private decodeCell(key: string, raw: unknown): unknown {
    const value = this.cellValue(raw);
    if (value === undefined || value === null || value === '') {
      if (jsonColumns.has(key)) {
        if (key === 'data' || key === 'meta') return {};
        if (key === 'aliases' || key === 'folders' || key === 'fileTypes') return [];
        return null;
      }
      return undefined;
    }
    if (jsonColumns.has(key)) {
      if (typeof value !== 'string') return value;
      try {
        return JSON.parse(value) as unknown;
      } catch {
        return value;
      }
    }
    if (numberColumns.has(key)) return Number(value);
    if (booleanColumns.has(key)) return value === true || String(value).toUpperCase() === 'TRUE';
    return value instanceof Date ? value.toISOString() : String(value);
  }

  private cellValue(raw: unknown): unknown {
    if (raw && typeof raw === 'object') {
      const cell = raw as { text?: unknown; result?: unknown; richText?: { text?: string }[] };
      if (typeof cell.text === 'string') return cell.text;
      if (Array.isArray(cell.richText)) return cell.richText.map((part) => part.text ?? '').join('');
      if ('result' in cell) return cell.result;
      return undefined;
    }
    return raw;
  }

  private writeRow(sheet: ExcelJS.Worksheet, rows: Map<string, Row>, row: Row): void {
    const rowNumber = this.findRowNumber(sheet, row.id) ?? sheet.rowCount + 1;
    const headers = this.headers(sheet);
    const missing = Object.keys(row).filter((key) => row[key] !== undefined && !headers.includes(key));
    if (missing.length) {
      const headerRow = sheet.getRow(1);
      missing.forEach((header) => (headerRow.getCell(headerRow.cellCount + 1).value = header));
    }
    this.writeObjectRow(sheet, rowNumber, this.headers(sheet), row);
    rows.set(row.id, row);
  }

  private writeObjectRow(
    sheet: ExcelJS.Worksheet,
    rowNumber: number,
    headers: readonly string[],
    row: Record<string, unknown>,
  ): void {
    const sheetRow = sheet.getRow(rowNumber);
    headers.forEach((header, index) => {
      sheetRow.getCell(index + 1).value = this.encodeCell(header, row[header]);
    });
    sheetRow.commit();
  }

  private appendRows(sheet: ExcelJS.Worksheet, rows: readonly Row[]): void {
    for (const row of rows) {
      this.writeObjectRow(sheet, sheet.rowCount + 1, this.headers(sheet), row);
    }
  }

  private encodeCell(key: string, value: unknown): ExcelJS.CellValue {
    if (value === undefined || value === null) return null;
    if (jsonColumns.has(key) || (typeof value === 'object' && !(value instanceof Date))) {
      return JSON.stringify(value);
    }
    if (value instanceof Date) return value.toISOString();
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return value;
    return String(value);
  }

  private findRowNumber(sheet: ExcelJS.Worksheet, id: string): number | undefined {
    const idColumn = this.headers(sheet).indexOf('id') + 1;
    if (!idColumn) return undefined;
    for (let rowNumber = 2; rowNumber <= sheet.rowCount; rowNumber++) {
      if (String(this.cellValue(sheet.getRow(rowNumber).getCell(idColumn).value) ?? '') === id)
        return rowNumber;
    }
    return undefined;
  }

  private nextRequirementNumber(rows: Map<string, Row>): number {
    let max = 0;
    for (const row of rows.values()) {
      const match = /^YR-(\d+)$/.exec(String(row['number'] ?? ''));
      if (match) max = Math.max(max, Number(match[1]));
    }
    return max;
  }

  private stamp(): string {
    this.lastStamp = Math.max(this.clock().getTime(), this.lastStamp + 1);
    return new Date(this.lastStamp).toISOString();
  }

  private updateStampFromWorkbook(workbook: ExcelJS.Workbook): void {
    for (const table of tableNames) {
      for (const row of this.readRows(workbook, recordSheets[table]).values()) {
        const timestamp = Date.parse(String(row.updatedAt ?? ''));
        if (Number.isFinite(timestamp)) this.lastStamp = Math.max(this.lastStamp, timestamp);
      }
    }
  }

  private clone<T>(value: unknown): T {
    return structuredClone(value) as T;
  }
}

export { OneDriveAdapter as OneDriveWorkbookAdapter };
