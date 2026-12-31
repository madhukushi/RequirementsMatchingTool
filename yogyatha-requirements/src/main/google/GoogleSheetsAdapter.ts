import type { BaseRecord, ComputerInfo, RecordByTable, Requirement, TableName } from '../../shared/types';
import {
  ConflictError,
  NotFoundError,
  provisionalNumberPrefix,
  type ListOptions,
  type StorageAdapter,
} from '../storage/StorageAdapter';
import { GoogleApiError, GoogleHttp, type GoogleEndpoints } from './GoogleHttp';
import {
  columnLetter,
  computersTab,
  decodeRow,
  encodeRow,
  headerForTab,
  missingColumns,
  settingsTab,
  tabNames,
} from './rowCodec';

type Row = BaseRecord & Record<string, unknown>;

interface Tab {
  header: string[];
  /** Record id to sheet row number (1-based, the header is row 1). */
  ids: Map<string, number>;
  rows: Map<string, Row>;
  /** The Sheet's modified time when this copy was read. Empty after our own write, which forces a re-read. */
  marker: string;
  sheetId: number | undefined;
}

export interface GoogleSheetsOptions {
  http: GoogleHttp;
  endpoints: GoogleEndpoints;
  spreadsheetId: string;
  /** The shared "Yogyatha" folder in Drive. Photos go in sub-folders of it. */
  folderId: string;
  clock?: () => Date;
}

/** A pull re-reads rows from the last few minutes, so a computer with a slow clock cannot make a change invisible. */
const overlapMs = 5 * 60_000;
/** Google takes a file and its name in one request only up to 5 MB. */
const multipartLimit = 5 * 1024 * 1024;
const heartbeatEveryMs = 5 * 60_000;
const range = (tab: string, a1: string): string => encodeURIComponent(`${tab}!${a1}`);

/**
 * The shared database in one Google Sheet, one tab per table (docs/04 "Google Sheets adapter details").
 * Rows are found by id and columns by header name, so people may reorder or add columns in the browser.
 * Conflicts are caught on a best-effort basis: the row is read again just before it is written.
 */
export class GoogleSheetsAdapter implements StorageAdapter {
  readonly kind = 'googleSheet' as const;
  readonly createBatchSize = 200;
  private readonly tabs = new Map<string, Tab>();
  private readonly folders = new Map<string, string>();
  private readonly clock: () => Date;
  private lastStamp = 0;
  private modifiedAt: { at: number; value: string } | null = null;
  private lastBeat: { at: number; key: string } | null = null;

  constructor(private readonly o: GoogleSheetsOptions) {
    this.clock = o.clock ?? (() => new Date());
  }

  get spreadsheetUrl(): string {
    return `https://docs.google.com/spreadsheets/d/${this.o.spreadsheetId}`;
  }

  get sharedUrl(): string {
    return this.spreadsheetUrl;
  }

  private get base(): string {
    return `${this.o.endpoints.sheets}/${this.o.spreadsheetId}`;
  }

  /** Strictly increasing, and always after anything already seen in the Sheet. */
  private stamp(): string {
    this.lastStamp = Math.max(this.clock().getTime(), this.lastStamp + 1);
    return new Date(this.lastStamp).toISOString();
  }

  // ---- connection ----

  /** Makes sure every tab exists and has its header row. Safe to call on every start. */
  async connect(): Promise<void> {
    const meta = await this.o.http.json<{ sheets?: { properties: { sheetId: number; title: string } }[] }>(
      'GET',
      `${this.base}?fields=sheets.properties(sheetId,title)`,
    );
    const have = new Map((meta.sheets ?? []).map((s) => [s.properties.title, s.properties.sheetId]));
    const wanted = [...Object.values(tabNames), computersTab, settingsTab];
    const missing = wanted.filter((t) => !have.has(t));
    if (missing.length) {
      await this.o.http.json('POST', `${this.base}:batchUpdate`, {
        requests: missing.map((title) => ({ addSheet: { properties: { title } } })),
      });
    }
    const firsts = await this.o.http.json<{ valueRanges?: { values?: unknown[][] }[] }>(
      'GET',
      `${this.base}/values:batchGet?${wanted.map((t) => `ranges=${range(t, '1:1')}`).join('&')}`,
    );
    const empty = wanted.filter((_, i) => !firsts.valueRanges?.[i]?.values?.[0]?.length);
    if (empty.length) {
      await this.o.http.json('POST', `${this.base}/values:batchUpdate`, {
        valueInputOption: 'RAW',
        data: empty.map((t) => ({ range: `${t}!A1`, values: [headerForTab(t)] })),
      });
    }
  }

  async health(): Promise<{ ok: boolean; message?: string }> {
    try {
      await this.modified(true);
      return { ok: true };
    } catch (err) {
      return { ok: false, message: err instanceof Error ? err.message : 'Not reachable' };
    }
  }

  /** The Sheet's last-modified time. One cheap call tells a pull whether any table could have changed. */
  private async modified(force = false): Promise<string> {
    const now = Date.now();
    if (!force && this.modifiedAt && now - this.modifiedAt.at < 2000) return this.modifiedAt.value;
    const f = await this.o.http.json<{ modifiedTime?: string; version?: string }>(
      'GET',
      `${this.o.endpoints.drive}/files/${this.o.spreadsheetId}?fields=modifiedTime,version`,
    );
    const value = `${f.modifiedTime ?? ''}#${f.version ?? ''}`;
    this.modifiedAt = { at: now, value };
    return value;
  }

  // ---- reading tabs ----

  private async readTab(name: string): Promise<Tab> {
    const marker = await this.modified(true);
    const res = await this.o.http.json<{ values?: unknown[][] }>(
      'GET',
      `${this.base}/values/${range(name, 'A:ZZ')}?valueRenderOption=UNFORMATTED_VALUE`,
    );
    const values = res.values ?? [];
    const header = (values[0] ?? []).map((c) => String(c));
    const tab: Tab = {
      header,
      ids: new Map(),
      rows: new Map(),
      marker,
      sheetId: this.tabs.get(name)?.sheetId,
    };
    values.slice(1).forEach((cells, i) => {
      const row = decodeRow(header, cells) as Row;
      if (!row.id) return;
      tab.ids.set(row.id, i + 2);
      tab.rows.set(row.id, row);
      if (row.updatedAt) this.lastStamp = Math.max(this.lastStamp, new Date(row.updatedAt).getTime());
    });
    this.tabs.set(name, tab);
    return tab;
  }

  /** The cached copy if the Sheet has not changed since it was read, otherwise a new read. */
  private async freshTab(name: string): Promise<Tab> {
    const cached = this.tabs.get(name);
    if (cached && cached.marker && cached.marker === (await this.modified(true))) return cached;
    return this.readTab(name);
  }

  private async loadedTab(name: string): Promise<Tab> {
    return this.tabs.get(name) ?? this.readTab(name);
  }

  private async readRow(name: string, id: string): Promise<{ row: Row; at: number; tab: Tab } | null> {
    for (let pass = 0; pass < 2; pass++) {
      const tab = pass === 0 ? await this.loadedTab(name) : await this.readTab(name);
      const at = tab.ids.get(id);
      if (!at) {
        if (pass === 0) continue;
        return null;
      }
      const res = await this.o.http.json<{ values?: unknown[][] }>(
        'GET',
        `${this.base}/values/${range(name, `${at}:${at}`)}?valueRenderOption=UNFORMATTED_VALUE`,
      );
      const row = decodeRow(tab.header, res.values?.[0] ?? []) as Row;
      if (row.id === id) return { row, at, tab };
      // The row moved (someone sorted or deleted rows in the browser). Read the whole tab again.
    }
    return null;
  }

  private async ensureColumns(
    name: string,
    tab: Tab,
    rows: readonly Record<string, unknown>[],
  ): Promise<void> {
    const extra = [...new Set(rows.flatMap((r) => missingColumns(tab.header, r)))];
    if (!extra.length) return;
    const header = [...tab.header, ...extra];
    await this.o.http.json(
      'PUT',
      `${this.base}/values/${range(name, `A1:${columnLetter(header.length)}1`)}?valueInputOption=RAW`,
      { values: [header] },
    );
    tab.header = header;
  }

  private async writeRow(name: string, tab: Tab, at: number, row: Row): Promise<void> {
    await this.ensureColumns(name, tab, [row]);
    await this.o.http.json(
      'PUT',
      `${this.base}/values/${range(name, `A${at}:${columnLetter(tab.header.length)}${at}`)}?valueInputOption=RAW`,
      { values: [encodeRow(tab.header, row)] },
    );
    tab.rows.set(row.id, row);
    tab.marker = '';
    this.modifiedAt = null;
  }

  private static clone<T>(row: Row): T {
    return structuredClone(row) as unknown as T;
  }

  // ---- StorageAdapter: records ----

  async list<K extends TableName>(table: K, opts: ListOptions = {}): Promise<RecordByTable[K][]> {
    const tab = await this.freshTab(tabNames[table]);
    const floor = opts.since ? new Date(new Date(opts.since).getTime() - overlapMs).toISOString() : '';
    const rows = [...tab.rows.values()].filter((r) => !floor || r.updatedAt > floor);
    rows.sort((a, b) => a.updatedAt.localeCompare(b.updatedAt));
    return structuredClone(rows) as unknown as RecordByTable[K][];
  }

  async get<K extends TableName>(table: K, id: string): Promise<RecordByTable[K] | null> {
    const found = await this.readRow(tabNames[table], id);
    return found ? GoogleSheetsAdapter.clone<RecordByTable[K]>(found.row) : null;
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
    const name = tabNames[table];
    const tab = await this.freshTab(name);
    let next = table === 'requirements' ? nextNumber(tab) : 0;

    const results: Row[] = [];
    const fresh: Row[] = [];
    for (const input of rows) {
      const existing = tab.rows.get(input.id);
      if (existing) {
        results.push(existing);
        continue;
      }
      const stored = { ...(structuredClone(input) as unknown as Row), version: 1, updatedAt: this.stamp() };
      if (table === 'requirements') {
        const req = stored as unknown as Requirement;
        if (req.number.startsWith(provisionalNumberPrefix)) {
          next += 1;
          req.number = `YR-${String(next).padStart(4, '0')}`;
        }
      }
      fresh.push(stored);
      results.push(stored);
    }
    if (fresh.length) {
      await this.ensureColumns(name, tab, fresh);
      const res = await this.o.http.json<{ updates?: { updatedRange?: string } }>(
        'POST',
        `${this.base}/values/${range(name, 'A1')}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
        { values: fresh.map((r) => encodeRow(tab.header, r)) },
      );
      const start = /!\D*(\d+)/.exec(res.updates?.updatedRange ?? '')?.[1];
      fresh.forEach((r, i) => {
        tab.rows.set(r.id, r);
        if (start) tab.ids.set(r.id, Number(start) + i);
      });
      tab.marker = '';
      this.modifiedAt = null;
    }
    return results.map((r) => GoogleSheetsAdapter.clone<RecordByTable[K]>(r));
  }

  async update<K extends TableName>(table: K, row: RecordByTable[K]): Promise<RecordByTable[K]> {
    const name = tabNames[table];
    const found = await this.readRow(name, row.id);
    if (!found) throw new NotFoundError(table, row.id);
    const { row: stored, at, tab } = found;
    if (stored.version > row.version) throw new ConflictError(table, stored as unknown as RecordByTable[K]);
    const next: Row = {
      ...(structuredClone(row) as unknown as Row),
      version: stored.version + 1,
      updatedAt: this.stamp(),
    };
    // The record number is given by the shared database and never changes afterwards.
    if (table === 'requirements') next['number'] = stored['number'];
    await this.writeRow(name, tab, at, next);
    return GoogleSheetsAdapter.clone<RecordByTable[K]>(next);
  }

  private async mutate(table: TableName, id: string, change: (row: Row) => Row): Promise<void> {
    const name = tabNames[table];
    const found = await this.readRow(name, id);
    if (!found) throw new NotFoundError(table, id);
    const next = change(found.row);
    if (next === found.row) return;
    await this.writeRow(name, found.tab, found.at, {
      ...next,
      version: found.row.version + 1,
      updatedAt: this.stamp(),
    });
  }

  async softDelete(table: TableName, id: string, by: string): Promise<void> {
    await this.mutate(table, id, (row) =>
      row.deletedAt ? row : { ...row, deletedAt: this.clock().toISOString(), deletedBy: by },
    );
  }

  async restore(table: TableName, id: string): Promise<void> {
    await this.mutate(table, id, (row) => {
      if (!row.deletedAt) return row;
      const { deletedAt: _a, deletedBy: _b, ...rest } = row;
      return rest as Row;
    });
  }

  async purge(table: TableName, id: string): Promise<void> {
    const name = tabNames[table];
    const found = await this.readRow(name, id);
    if (!found) return;
    const sheetId = await this.sheetIdOf(name);
    await this.o.http.json('POST', `${this.base}:batchUpdate`, {
      requests: [
        {
          deleteDimension: {
            range: { sheetId, dimension: 'ROWS', startIndex: found.at - 1, endIndex: found.at },
          },
        },
      ],
    });
    this.tabs.delete(name); // every row below moved up, so the row numbers are wrong now
    this.modifiedAt = null;
  }

  private async sheetIdOf(name: string): Promise<number> {
    const meta = await this.o.http.json<{ sheets?: { properties: { sheetId: number; title: string } }[] }>(
      'GET',
      `${this.base}?fields=sheets.properties(sheetId,title)`,
    );
    const hit = meta.sheets?.find((s) => s.properties.title === name);
    if (!hit) throw new GoogleApiError(404, `The tab ${name} is missing from the Sheet.`);
    return hit.properties.sheetId;
  }

  // ---- computers ----

  async heartbeat(info: ComputerInfo): Promise<void> {
    const key = JSON.stringify({ ...info, lastSeen: '' });
    const now = Date.now();
    if (this.lastBeat && this.lastBeat.key === key && now - this.lastBeat.at < heartbeatEveryMs) return;
    const tab = await this.readTab(computersTab);
    const row = { ...info } as unknown as Row;
    const at = tab.ids.get(info.id);
    await this.ensureColumns(computersTab, tab, [row]);
    if (at) {
      await this.o.http.json(
        'PUT',
        `${this.base}/values/${range(computersTab, `A${at}:${columnLetter(tab.header.length)}${at}`)}?valueInputOption=RAW`,
        { values: [encodeRow(tab.header, row)] },
      );
    } else {
      await this.o.http.json(
        'POST',
        `${this.base}/values/${range(computersTab, 'A1')}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
        { values: [encodeRow(tab.header, row)] },
      );
    }
    this.tabs.delete(computersTab);
    this.modifiedAt = null;
    this.lastBeat = { at: now, key };
  }

  async computers(): Promise<ComputerInfo[]> {
    const tab = await this.freshTab(computersTab);
    return structuredClone([...tab.rows.values()]) as unknown as ComputerInfo[];
  }

  // ---- files (Drive) ----

  private async folderFor(segments: readonly string[]): Promise<string> {
    let parent = this.o.folderId;
    for (const name of segments) {
      const key = `${parent}/${name}`;
      const cached = this.folders.get(key);
      if (cached) {
        parent = cached;
        continue;
      }
      const q = `name='${name.replace(/'/g, "\\'")}' and '${parent}' in parents and mimeType='application/vnd.google-apps.folder' and trashed=false`;
      const found = await this.o.http.json<{ files?: { id: string }[] }>(
        'GET',
        `${this.o.endpoints.drive}/files?q=${encodeURIComponent(q)}&fields=files(id)&pageSize=1`,
      );
      let id = found.files?.[0]?.id;
      if (!id) {
        const made = await this.o.http.json<{ id: string }>(
          'POST',
          `${this.o.endpoints.drive}/files?fields=id`,
          {
            name,
            mimeType: 'application/vnd.google-apps.folder',
            parents: [parent],
          },
        );
        id = made.id;
      }
      this.folders.set(key, id);
      parent = id;
    }
    return parent;
  }

  async putFile(path: string, data: Buffer, mime: string): Promise<{ fileId: string }> {
    const parts = path.split('/').filter(Boolean);
    const fileName = parts.pop() ?? 'file';
    const parent = await this.folderFor(parts);
    if (data.length > multipartLimit) return this.putLarge(fileName, parent, data, mime);
    const boundary = `yogyatha-${this.clock().getTime().toString(36)}`;
    const meta = JSON.stringify({ name: fileName, parents: [parent] });
    const body = Buffer.concat([
      Buffer.from(`--${boundary}\r\ncontent-type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n`),
      Buffer.from(`--${boundary}\r\ncontent-type: ${mime}\r\n\r\n`),
      data,
      Buffer.from(`\r\n--${boundary}--`),
    ]);
    const res = await this.o.http.request(
      'POST',
      `${this.o.endpoints.upload}/files?uploadType=multipart&fields=id`,
      body,
      { 'content-type': `multipart/related; boundary=${boundary}` },
    );
    const made = (await res.json()) as { id: string };
    return { fileId: made.id };
  }

  /** Google's resumable upload: first the name, then the bytes to the address it answers with. */
  private async putLarge(
    name: string,
    parent: string,
    data: Buffer,
    mime: string,
  ): Promise<{ fileId: string }> {
    const start = await this.o.http.request(
      'POST',
      `${this.o.endpoints.upload}/files?uploadType=resumable&fields=id`,
      JSON.stringify({ name, parents: [parent] }),
      {
        'content-type': 'application/json; charset=UTF-8',
        'x-upload-content-type': mime,
        'x-upload-content-length': String(data.length),
      },
    );
    const address = start.headers.get('location');
    // The sign-in token goes with the bytes, so they are only ever sent to Google's own upload address.
    if (!address?.startsWith(`${this.o.endpoints.upload}/`)) {
      throw new Error('Google did not accept the upload.');
    }
    const res = await this.o.http.request('PUT', address, new Uint8Array(data), { 'content-type': mime });
    const made = (await res.json()) as { id: string };
    return { fileId: made.id };
  }

  async getFile(fileId: string): Promise<Buffer> {
    const res = await this.o.http.request('GET', `${this.o.endpoints.drive}/files/${fileId}?alt=media`);
    return Buffer.from(await res.arrayBuffer());
  }

  async deleteFile(fileId: string): Promise<void> {
    try {
      await this.o.http.request('DELETE', `${this.o.endpoints.drive}/files/${fileId}`);
    } catch (err) {
      if (!(err instanceof GoogleApiError && err.status === 404)) throw err;
    }
  }
}

function nextNumber(tab: Tab): number {
  let max = 0;
  for (const row of tab.rows.values()) {
    const n = /^YR-(\d+)$/.exec(String(row['number']));
    if (n) max = Math.max(max, Number(n[1]));
  }
  return max;
}
