import { tableNames, type BaseRecord, type ComputerInfo, type RecordByTable, type Requirement, type TableName } from '../../shared/types';
import {
  ConflictError,
  NotFoundError,
  provisionalNumberPrefix,
  type ListOptions,
  type StorageAdapter,
} from '../storage/StorageAdapter';
import { GoogleApiError, GoogleHttp, type GoogleEndpoints } from './GoogleHttp';
import { computersTab, tabNames } from './rowCodec';

type Row = BaseRecord & Record<string, unknown>;

interface DriveFile {
  id: string;
  name: string;
  version?: string;
}

interface StoredFile<T> {
  file: DriveFile;
  value: T;
  etag?: string;
}

export interface GoogleDriveOptions {
  http: GoogleHttp;
  endpoints: GoogleEndpoints;
  /** The shared folder in which record tables and binary-file folders are created. */
  folderId: string;
  clock?: () => Date;
}

const folderMime = 'application/vnd.google-apps.folder';
const overlapMs = 5 * 60_000;
const multipartLimit = 5 * 1024 * 1024;
const heartbeatEveryMs = 5 * 60_000;

/**
 * Stores each table record as a JSON file beneath its table folder. Drive's file ids are used
 * for updates/deletes; the record id in the JSON document remains the stable application key.
 */
export class GoogleDriveAdapter implements StorageAdapter {
  readonly kind = 'googleDrive' as const;
  /** Each create performs a lookup and an upload; keep pushes to a reasonable number of API calls. */
  readonly createBatchSize = 25;

  private readonly folders = new Map<string, string>();
  private readonly clock: () => Date;
  private lastStamp = 0;
  private uploadCounter = 0;
  private lastBeat: { at: number; key: string } | null = null;

  constructor(private readonly o: GoogleDriveOptions) {
    this.clock = o.clock ?? (() => new Date());
  }

  get sharedUrl(): string {
    return `https://drive.google.com/drive/folders/${this.o.folderId}`;
  }

  private get drive(): string {
    return this.o.endpoints.drive;
  }

  private get upload(): string {
    return this.o.endpoints.upload;
  }

  private stamp(): string {
    this.lastStamp = Math.max(this.clock().getTime(), this.lastStamp + 1);
    return new Date(this.lastStamp).toISOString();
  }

  private queryOptions(): string {
    return 'supportsAllDrives=true&includeItemsFromAllDrives=true';
  }

  async connect(): Promise<void> {
    for (const name of [...Object.values(tabNames), computersTab]) await this.folderFor([name]);
  }

  async health(): Promise<{ ok: boolean; message?: string }> {
    try {
      await this.o.http.json('GET', `${this.drive}/files/${encodeURIComponent(this.o.folderId)}?fields=id`);
      return { ok: true };
    } catch (err) {
      return { ok: false, message: err instanceof Error ? err.message : 'Not reachable' };
    }
  }

  async isEmpty(): Promise<boolean> {
    for (const table of tableNames) {
      if ((await this.readAll(table)).length > 0) return false;
    }
    return (await this.computers()).length === 0;
  }

  private async folderFor(segments: readonly string[]): Promise<string> {
    let parent = this.o.folderId;
    for (const name of segments) {
      const key = `${parent}/${name}`;
      const cached = this.folders.get(key);
      if (cached) {
        parent = cached;
        continue;
      }
      const q = `name='${this.escapeQuery(name)}' and '${this.escapeQuery(parent)}' in parents and mimeType='${folderMime}' and trashed=false`;
      const found = await this.o.http.json<{ files?: DriveFile[] }>(
        'GET',
        `${this.drive}/files?q=${encodeURIComponent(q)}&fields=files(id,name)&pageSize=1&${this.queryOptions()}`,
      );
      let id = found.files?.[0]?.id;
      if (!id) {
        try {
          const made = await this.o.http.json<{ id: string }>(
            'POST',
            `${this.drive}/files?fields=id&supportsAllDrives=true`,
            { name, mimeType: folderMime, parents: [parent] },
          );
          id = made.id;
        } catch (err) {
          // Another computer may have created the same folder after our lookup.
          if (!(err instanceof GoogleApiError && err.status === 409)) throw err;
          const retry = await this.o.http.json<{ files?: DriveFile[] }>(
            'GET',
            `${this.drive}/files?q=${encodeURIComponent(q)}&fields=files(id,name)&pageSize=1&${this.queryOptions()}`,
          );
          id = retry.files?.[0]?.id;
          if (!id) throw err;
        }
      }
      if (!id) throw new Error(`Google did not return the ${name} folder id.`);
      this.folders.set(key, id);
      parent = id;
    }
    return parent;
  }

  private escapeQuery(value: string): string {
    return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  }

  private fileName(id: string): string {
    return `${encodeURIComponent(id)}.json`;
  }

  private async findFiles(parent: string, name?: string): Promise<DriveFile[]> {
    const clauses = [`'${this.escapeQuery(parent)}' in parents`, 'trashed=false'];
    if (name !== undefined) clauses.push(`name='${this.escapeQuery(name)}'`);
    const q = clauses.join(' and ');
    const result: DriveFile[] = [];
    let pageToken = '';
    do {
      const page = await this.o.http.json<{ files?: DriveFile[]; nextPageToken?: string }>(
        'GET',
        `${this.drive}/files?q=${encodeURIComponent(q)}&fields=nextPageToken,files(id,name,version)&pageSize=1000&${this.queryOptions()}${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`,
      );
      result.push(...(page.files ?? []));
      pageToken = page.nextPageToken ?? '';
    } while (pageToken);
    return result;
  }

  private async findRecord<K extends TableName>(
    table: K,
    id: string,
  ): Promise<StoredFile<RecordByTable[K]> | null> {
    const parent = await this.folderFor([tabNames[table]]);
    const file = (await this.findFiles(parent, this.fileName(id)))[0];
    if (!file) return null;
    try {
      const response = await this.o.http.request(
        'GET',
        `${this.drive}/files/${encodeURIComponent(file.id)}?alt=media&supportsAllDrives=true`,
      );
      const value = (await response.json()) as RecordByTable[K];
      this.observe(value);
      return { file, value, etag: response.headers.get('etag') ?? undefined };
    } catch (err) {
      if (err instanceof GoogleApiError && err.status === 404) return null;
      throw err;
    }
  }

  private async readAll<K extends TableName>(table: K): Promise<RecordByTable[K][]> {
    const parent = await this.folderFor([tabNames[table]]);
    const files = await this.findFiles(parent);
    const rows: RecordByTable[K][] = [];
    for (const file of files) {
      if (!file.name.endsWith('.json')) continue;
      try {
        const response = await this.o.http.request(
          'GET',
          `${this.drive}/files/${encodeURIComponent(file.id)}?alt=media&supportsAllDrives=true`,
        );
        const row = (await response.json()) as RecordByTable[K];
        if (row && typeof row.id === 'string') {
          this.observe(row);
          rows.push(row);
        }
      } catch (err) {
        // A concurrent purge can remove a file after it appeared in the listing.
        if (!(err instanceof GoogleApiError && err.status === 404)) throw err;
      }
    }
    return rows;
  }

  async list<K extends TableName>(table: K, opts: ListOptions = {}): Promise<RecordByTable[K][]> {
    const floor = opts.since
      ? new Date(new Date(opts.since).getTime() - overlapMs).toISOString()
      : '';
    const rows = (await this.readAll(table)).filter((row) => !floor || row.updatedAt > floor);
    rows.sort((a, b) => a.updatedAt.localeCompare(b.updatedAt));
    return structuredClone(rows);
  }

  async get<K extends TableName>(table: K, id: string): Promise<RecordByTable[K] | null> {
    const found = await this.findRecord(table, id);
    return found ? structuredClone(found.value) : null;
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
    let nextNumber = 0;
    if (
      table === 'requirements' &&
      rows.some((row) =>
        (row as unknown as Requirement).number.startsWith(provisionalNumberPrefix),
      )
    ) {
      nextNumber = this.nextNumber((await this.readAll('requirements')) as unknown as Row[]);
    }
    const stored: RecordByTable[K][] = [];
    for (const input of rows) {
      const existing = await this.findRecord(table, input.id);
      if (existing) {
        stored.push(structuredClone(existing.value));
        continue;
      }
      const next: Row = {
        ...(structuredClone(input) as unknown as Row),
        version: 1,
        updatedAt: this.stamp(),
      };
      if (table === 'requirements') {
        const requirement = next as unknown as Requirement;
        if (requirement.number.startsWith(provisionalNumberPrefix)) {
          nextNumber += 1;
          requirement.number = `YR-${String(nextNumber).padStart(4, '0')}`;
        }
      }
      try {
        await this.uploadJson(
          this.fileName(input.id),
          await this.folderFor([tabNames[table]]),
          next,
        );
        stored.push(structuredClone(next) as unknown as RecordByTable[K]);
      } catch (err) {
        if (err instanceof GoogleApiError && err.status === 409) {
          const raced = await this.findRecord(table, input.id);
          if (raced) {
            stored.push(structuredClone(raced.value));
            continue;
          }
        }
        throw err;
      }
    }
    return stored;
  }

  async update<K extends TableName>(table: K, row: RecordByTable[K]): Promise<RecordByTable[K]> {
    const found = await this.findRecord(table, row.id);
    if (!found) throw new NotFoundError(table, row.id);
    if (found.value.version > row.version) {
      throw new ConflictError(table, structuredClone(found.value));
    }

    // Re-read the file immediately before writing. If Google returns an ETag, use it as an additional
    // conditional-write guard; otherwise the version re-check still narrows the race window.
    const latest = await this.readRecordFile<RecordByTable[K]>(found.file.id);
    if (latest && latest.value.version > row.version) {
      throw new ConflictError(table, structuredClone(latest.value));
    }
    const next = {
      ...(structuredClone(row) as unknown as Row),
      version: (latest?.value.version ?? found.value.version) + 1,
      updatedAt: this.stamp(),
    };
    if (table === 'requirements') {
      (next as Row)['number'] = (found.value as unknown as Row)['number'];
    }
    try {
      await this.uploadJson(this.fileName(row.id), '', next, found.file.id, latest?.etag ?? found.etag);
    } catch (err) {
      if (err instanceof GoogleApiError && err.status === 404) throw new NotFoundError(table, row.id);
      if (err instanceof GoogleApiError && (err.status === 409 || err.status === 412)) {
        const current = await this.findRecord(table, row.id);
        if (current) throw new ConflictError(table, structuredClone(current.value));
      }
      throw err;
    }
    return structuredClone(next) as unknown as RecordByTable[K];
  }

  private async readRecordFile<T extends BaseRecord>(fileId: string): Promise<StoredFile<T> | null> {
    try {
      const response = await this.o.http.request(
        'GET',
        `${this.drive}/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`,
      );
      const value = (await response.json()) as T;
      this.observe(value);
      return {
        file: { id: fileId, name: '' },
        value,
        etag: response.headers.get('etag') ?? undefined,
      };
    } catch (err) {
      if (err instanceof GoogleApiError && err.status === 404) return null;
      throw err;
    }
  }

  private observe(row: BaseRecord): void {
    const updatedAt = Date.parse(row.updatedAt);
    if (Number.isFinite(updatedAt)) this.lastStamp = Math.max(this.lastStamp, updatedAt);
  }

  private async mutate(
    table: TableName,
    id: string,
    change: (row: Row) => Row,
  ): Promise<void> {
    const found = await this.findRecord(table, id);
    if (!found) throw new NotFoundError(table, id);
    const changed = change(found.value as unknown as Row);
    if (changed === (found.value as unknown as Row)) return;
    const next = {
      ...changed,
      version: found.value.version + 1,
      updatedAt: this.stamp(),
    };
    const latest = await this.readRecordFile<RecordByTable[typeof table]>(found.file.id);
    if (!latest) throw new NotFoundError(table, id);
    if (latest.value.version > found.value.version) {
      throw new ConflictError(table, structuredClone(latest.value) as BaseRecord);
    }
    try {
      await this.uploadJson(this.fileName(id), '', next, found.file.id, latest.etag ?? found.etag);
    } catch (err) {
      if (err instanceof GoogleApiError && err.status === 404) throw new NotFoundError(table, id);
      if (err instanceof GoogleApiError && (err.status === 409 || err.status === 412)) {
        const current = await this.findRecord(table, id);
        if (current) throw new ConflictError(table, structuredClone(current.value) as BaseRecord);
        throw new NotFoundError(table, id);
      }
      throw err;
    }
  }

  async softDelete(table: TableName, id: string, by: string): Promise<void> {
    await this.mutate(table, id, (row) =>
      row.deletedAt ? row : { ...row, deletedAt: this.clock().toISOString(), deletedBy: by },
    );
  }

  async restore(table: TableName, id: string): Promise<void> {
    await this.mutate(table, id, (row) => {
      if (!row.deletedAt) return row;
      const { deletedAt: _deletedAt, deletedBy: _deletedBy, ...rest } = row;
      return rest as Row;
    });
  }

  async purge(table: TableName, id: string): Promise<void> {
    const found = await this.findRecord(table, id);
    if (!found) return;
    try {
      await this.o.http.request(
        'DELETE',
        `${this.drive}/files/${encodeURIComponent(found.file.id)}?supportsAllDrives=true`,
      );
    } catch (err) {
      if (!(err instanceof GoogleApiError && err.status === 404)) throw err;
    }
  }

  async heartbeat(info: ComputerInfo): Promise<void> {
    const key = JSON.stringify({ ...info, lastSeen: '' });
    const now = Date.now();
    if (this.lastBeat && this.lastBeat.key === key && now - this.lastBeat.at < heartbeatEveryMs) return;
    const parent = await this.folderFor([computersTab]);
    const existing = (await this.findFiles(parent, this.fileName(info.id)))[0];
    await this.uploadJson(this.fileName(info.id), parent, info, existing?.id);
    this.lastBeat = { at: now, key };
  }

  async computers(): Promise<ComputerInfo[]> {
    const parent = await this.folderFor([computersTab]);
    const files = await this.findFiles(parent);
    const result: ComputerInfo[] = [];
    for (const file of files) {
      if (!file.name.endsWith('.json')) continue;
      try {
        const response = await this.o.http.request(
          'GET',
          `${this.drive}/files/${encodeURIComponent(file.id)}?alt=media&supportsAllDrives=true`,
        );
        const computer = (await response.json()) as ComputerInfo;
        if (computer && typeof computer.id === 'string') result.push(computer);
      } catch (err) {
        if (!(err instanceof GoogleApiError && err.status === 404)) throw err;
      }
    }
    return structuredClone(result);
  }

  async putFile(path: string, data: Buffer, mime: string): Promise<{ fileId: string }> {
    const parts = path.split('/').filter(Boolean);
    const name = parts.pop() || 'file';
    const parent = await this.folderFor(parts);
    const fileId = await this.uploadBytes(name, parent, data, mime, undefined, data.length > multipartLimit);
    return { fileId };
  }

  async getFile(fileId: string): Promise<Buffer> {
    const response = await this.o.http.request(
      'GET',
      `${this.drive}/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`,
    );
    return Buffer.from(await response.arrayBuffer());
  }

  async deleteFile(fileId: string): Promise<void> {
    try {
      await this.o.http.request(
        'DELETE',
        `${this.drive}/files/${encodeURIComponent(fileId)}?supportsAllDrives=true`,
      );
    } catch (err) {
      if (!(err instanceof GoogleApiError && err.status === 404)) throw err;
    }
  }

  private async uploadJson(
    name: string,
    parent: string,
    value: unknown,
    existingId?: string,
    etag?: string,
  ): Promise<string> {
    return this.uploadBytes(
      name,
      parent,
      Buffer.from(JSON.stringify(value), 'utf8'),
      'application/json; charset=UTF-8',
      existingId,
      false,
      etag,
    );
  }

  private async uploadBytes(
    name: string,
    parent: string,
    data: Buffer,
    mime: string,
    existingId?: string,
    resumable = false,
    etag?: string,
  ): Promise<string> {
    if (resumable) return this.uploadLarge(name, parent, data, mime);
    this.uploadCounter += 1;
    const boundary = `yogyatha-drive-${this.clock().getTime().toString(36)}-${this.uploadCounter}`;
    const metadata: Record<string, unknown> = { name };
    if (parent) metadata.parents = [parent];
    const body = Buffer.concat([
      Buffer.from(`--${boundary}\r\ncontent-type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n`),
      Buffer.from(`--${boundary}\r\ncontent-type: ${mime}\r\n\r\n`),
      data,
      Buffer.from(`\r\n--${boundary}--`),
    ]);
    const query = 'uploadType=multipart&fields=id,name,parents,version&supportsAllDrives=true';
    const url = `${this.upload}/files${existingId ? `/${encodeURIComponent(existingId)}` : ''}?${query}`;
    const headers: Record<string, string> = { 'content-type': `multipart/related; boundary=${boundary}` };
    if (etag) headers['if-match'] = etag;
    const response = await this.o.http.request(existingId ? 'PATCH' : 'POST', url, body, headers);
    const result = (await response.json()) as { id?: string };
    const id = result.id ?? existingId;
    if (!id) throw new Error('Google did not return the uploaded file id.');
    return id;
  }

  private async uploadLarge(
    name: string,
    parent: string,
    data: Buffer,
    mime: string,
  ): Promise<string> {
    this.uploadCounter += 1;
    const start = await this.o.http.request(
      'POST',
      `${this.upload}/files?uploadType=resumable&fields=id&supportsAllDrives=true`,
      JSON.stringify({ name, parents: [parent] }),
      {
        'content-type': 'application/json; charset=UTF-8',
        'x-upload-content-type': mime,
        'x-upload-content-length': String(data.length),
      },
    );
    const address = start.headers.get('location');
    if (!address?.startsWith(`${this.upload}/`)) throw new Error('Google did not accept the upload.');
    const response = await this.o.http.request('PUT', address, new Uint8Array(data), { 'content-type': mime });
    const result = (await response.json()) as { id?: string };
    if (!result.id) throw new Error('Google did not return the uploaded file id.');
    return result.id;
  }

  private nextNumber(rows: readonly Row[]): number {
    let max = 0;
    for (const row of rows) {
      const match = /^YR-(\d+)$/.exec(String(row['number']));
      if (match) max = Math.max(max, Number(match[1]));
    }
    return max;
  }
}
