import type { GoogleEndpoints } from '../../../src/main/google/GoogleHttp';

/**
 * A small stand-in for Google: sign-in, the Sheets calls and the Drive calls the app uses. Unit tests use its
 * `fetch` directly. The end-to-end tests put it behind a local web server (fakeGoogleServer.ts).
 * It only has to behave like Google for the calls the adapter makes.
 */
export const fakeEndpoints: GoogleEndpoints = {
  sheets: 'https://fake.google/sheets/v4/spreadsheets',
  drive: 'https://fake.google/drive/v3',
  upload: 'https://fake.google/upload/drive/v3',
  authorize: 'https://fake.google/auth',
  token: 'https://fake.google/token',
  userinfo: 'https://fake.google/userinfo',
};

type Cell = string | number | boolean;
interface Sheet {
  sheetId: number;
  rows: Cell[][];
}
interface Book {
  tabs: Map<string, Sheet>;
  modified: number;
  title: string;
}
interface DriveFile {
  id: string;
  name: string;
  parents: string[];
  mime: string;
  data: Buffer;
}

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const cellRe = /^([A-Z]+)(\d+)$/;
const colNum = (s: string): number => [...s].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);

export class FakeGoogle {
  books = new Map<string, Book>();
  files = new Map<string, DriveFile>();
  /** Who each sign-in code belongs to. */
  private codes = new Map<string, string>();
  private refreshTokens = new Map<string, string>();
  private accessTokens = new Map<string, string>();
  private counter = 0;
  offline = false;
  /** Accounts the Sheet is not shared with: Google answers 403. */
  forbidden = new Set<string>();
  /** Number of requests to answer with 429 before behaving. */
  quotaErrors = 0;
  /** Counts by kind, to check the app stays inside Google's limits. */
  count = { read: 0, write: 0, drive: 0 };
  /** Email used when the sign-in page is opened without a login hint. */
  defaultEmail = 'owner@example.com';

  private id(prefix: string): string {
    this.counter += 1;
    return `${prefix}${this.counter}`;
  }

  /** Makes every access token stop working, like an hour passing. The refresh token still works. */
  expireAccessTokens(): void {
    this.accessTokens.clear();
  }

  revokeRefreshTokens(): void {
    this.refreshTokens.clear();
  }

  book(id: string): Book {
    const b = this.books.get(id);
    if (!b) throw new Error(`No spreadsheet ${id}`);
    return b;
  }

  /** Rows of a tab as objects, for assertions. */
  table(bookId: string, tab: string): Record<string, Cell>[] {
    const sheet = this.book(bookId).tabs.get(tab);
    if (!sheet) return [];
    const [header = [], ...rows] = sheet.rows;
    return rows.map((r) => Object.fromEntries(header.map((h, i) => [String(h), r[i] ?? ''])));
  }

  /** Adds a row the way a person typing in the browser would. */
  appendRow(bookId: string, tab: string, row: Record<string, Cell>): void {
    const sheet = this.book(bookId).tabs.get(tab);
    if (!sheet) throw new Error('no tab');
    const header = sheet.rows[0] ?? [];
    sheet.rows.push(header.map((h) => row[String(h)] ?? ''));
    this.book(bookId).modified += 1;
  }

  /** Edits a row the way a person in the browser would. */
  editCell(bookId: string, tab: string, id: string, column: string, value: Cell): void {
    const sheet = this.book(bookId).tabs.get(tab);
    if (!sheet) throw new Error('no tab');
    const header = sheet.rows[0] ?? [];
    const ci = header.indexOf(column);
    const row = sheet.rows.find((r, i) => i > 0 && r[header.indexOf('id')] === id);
    if (!row || ci < 0) throw new Error('no such cell');
    row[ci] = value;
    this.book(bookId).modified += 1;
  }

  fetch = async (input: string, init: RequestInit = {}): Promise<Response> => {
    if (this.offline) throw new TypeError('fetch failed');
    const url = new URL(input);
    const method = (init.method ?? 'GET').toUpperCase();
    const headers = new Headers(init.headers);

    if (input.startsWith(fakeEndpoints.authorize)) return this.authorize(url);
    if (input.startsWith(fakeEndpoints.token)) return this.token(String(init.body ?? ''));
    if (input.startsWith(fakeEndpoints.userinfo) || headers.has('authorization')) {
      const bearer = headers.get('authorization')?.replace('Bearer ', '') ?? '';
      if (!this.accessTokens.has(bearer)) return json({ error: { message: 'Invalid Credentials' } }, 401);
      if (input.startsWith(fakeEndpoints.userinfo)) return json({ email: this.accessTokens.get(bearer) });
    }
    const who = this.accessTokens.get(headers.get('authorization')?.replace('Bearer ', '') ?? '');
    if (who && this.forbidden.has(who) && !input.startsWith(fakeEndpoints.userinfo)) {
      return json({ error: { message: 'The caller does not have permission' } }, 403);
    }
    if (this.quotaErrors > 0) {
      this.quotaErrors -= 1;
      return json({ error: { message: 'Quota exceeded' } }, 429);
    }
    if (input.startsWith(fakeEndpoints.sheets)) return this.sheets(url, method, init);
    if (input.startsWith(fakeEndpoints.upload)) return this.upload(url, method, init);
    if (input.startsWith(fakeEndpoints.drive)) return this.drive(url, method, init);
    return json({ error: { message: 'Not found' } }, 404);
  };

  // ---- sign-in ----

  private authorize(url: URL): Response {
    const email = url.searchParams.get('login_hint') ?? this.defaultEmail;
    const code = this.id('code-');
    this.codes.set(code, email);
    const back = new URL(url.searchParams.get('redirect_uri') ?? '');
    back.searchParams.set('code', code);
    back.searchParams.set('state', url.searchParams.get('state') ?? '');
    return new Response(null, { status: 302, headers: { location: back.toString() } });
  }

  private token(body: string): Response {
    const form = new URLSearchParams(body);
    if (form.get('grant_type') === 'authorization_code') {
      const email = this.codes.get(form.get('code') ?? '');
      if (!email || !form.get('code_verifier')) return json({ error: 'invalid_grant' }, 400);
      this.codes.delete(form.get('code') ?? '');
      const refresh = this.id('refresh-');
      this.refreshTokens.set(refresh, email);
      const access = this.id('access-');
      this.accessTokens.set(access, email);
      return json({ access_token: access, refresh_token: refresh, expires_in: 3600 });
    }
    const email = this.refreshTokens.get(form.get('refresh_token') ?? '');
    if (!email) return json({ error: 'invalid_grant' }, 400);
    const access = this.id('access-');
    this.accessTokens.set(access, email);
    return json({ access_token: access, expires_in: 3600 });
  }

  // ---- Sheets ----

  createBook(title: string, tabs: string[] = []): string {
    const id = `${this.id('book-')}-sheet-abcdefgh`;
    const book: Book = { tabs: new Map(), modified: 1, title };
    for (const t of tabs) book.tabs.set(t, { sheetId: this.counter++, rows: [] });
    this.books.set(id, book);
    this.files.set(id, {
      id,
      name: title,
      parents: [],
      mime: 'application/vnd.google-apps.spreadsheet',
      data: Buffer.alloc(0),
    });
    return id;
  }

  private sheets(url: URL, method: string, init: RequestInit): Response {
    const path = decodeURIComponent(url.pathname.replace('/sheets/v4/spreadsheets', ''));
    const body = init.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
    if (path === '' && method === 'POST') {
      const props = (body['properties'] ?? {}) as { title?: string };
      const tabs = ((body['sheets'] ?? []) as { properties: { title: string } }[]).map(
        (s) => s.properties.title,
      );
      this.count.write += 1;
      const id = this.createBook(props.title ?? 'Untitled', tabs);
      return json({ spreadsheetId: id, spreadsheetUrl: `https://docs.google.com/spreadsheets/d/${id}` });
    }
    const m = /^\/([^/:]+)(.*)$/.exec(path);
    const book = m && this.books.get(m[1] ?? '');
    if (!m || !book) return json({ error: { message: 'Requested entity was not found.' } }, 404);
    const rest = m[2] ?? '';

    if (rest === '' && method === 'GET') {
      this.count.read += 1;
      return json({
        spreadsheetId: m[1],
        sheets: [...book.tabs].map(([title, s]) => ({ properties: { sheetId: s.sheetId, title } })),
      });
    }
    if (rest === ':batchUpdate') {
      this.count.write += 1;
      for (const r of (body['requests'] ?? []) as Record<string, Record<string, unknown>>[]) {
        const add = r['addSheet'] as { properties: { title: string } } | undefined;
        if (add) book.tabs.set(add.properties.title, { sheetId: this.counter++, rows: [] });
        const del = r['deleteDimension'] as
          { range: { sheetId: number; startIndex: number; endIndex: number } } | undefined;
        if (del) {
          const sheet = [...book.tabs.values()].find((s) => s.sheetId === del.range.sheetId);
          sheet?.rows.splice(del.range.startIndex, del.range.endIndex - del.range.startIndex);
        }
      }
      book.modified += 1;
      return json({});
    }
    if (rest === '/values:batchGet') {
      this.count.read += 1;
      const ranges = url.searchParams.getAll('ranges');
      return json({ valueRanges: ranges.map((r) => ({ range: r, values: this.read(book, r) })) });
    }
    if (rest === '/values:batchUpdate') {
      this.count.write += 1;
      for (const d of (body['data'] ?? []) as { range: string; values: Cell[][] }[])
        this.write(book, d.range, d.values);
      book.modified += 1;
      return json({});
    }
    const v = /^\/values\/(.+?)(:append)?$/.exec(rest);
    if (v) {
      const rangeText = v[1] ?? '';
      if (method === 'GET') {
        this.count.read += 1;
        return json({ range: rangeText, values: this.read(book, rangeText) });
      }
      this.count.write += 1;
      const values = (body['values'] ?? []) as Cell[][];
      if (v[2]) {
        const tabName = rangeText.split('!')[0] ?? '';
        const sheet = book.tabs.get(tabName);
        if (!sheet) return json({ error: { message: `Unable to parse range: ${rangeText}` } }, 400);
        const first = sheet.rows.length + 1;
        sheet.rows.push(...values.map((r) => [...r]));
        book.modified += 1;
        return json({ updates: { updatedRange: `${tabName}!A${first}:Z${first + values.length - 1}` } });
      }
      this.write(book, rangeText, values);
      book.modified += 1;
      return json({});
    }
    return json({ error: { message: 'Not found' } }, 404);
  }

  private parse(book: Book, rangeText: string): { sheet: Sheet; row: number; col: number; rowEnd?: number } {
    const [tabName = '', area = ''] = rangeText.split('!');
    const sheet = book.tabs.get(tabName);
    if (!sheet) throw new Error(`Unable to parse range: ${rangeText}`);
    const [from = ''] = area.split(':');
    const cell = cellRe.exec(from);
    if (cell) return { sheet, col: colNum(cell[1] ?? 'A'), row: Number(cell[2]) };
    const to = area.split(':')[1] ?? '';
    if (/^\d+$/.test(from)) return { sheet, col: 1, row: Number(from), rowEnd: Number(to || from) };
    return { sheet, col: 1, row: 1 };
  }

  private read(book: Book, rangeText: string): Cell[][] {
    const { sheet, row, rowEnd } = this.parse(book, rangeText);
    const last = rowEnd ?? sheet.rows.length;
    const out = sheet.rows.slice(row - 1, last).map((r) => {
      const cells = [...r];
      while (cells.length && cells[cells.length - 1] === '') cells.pop();
      return cells;
    });
    while (out.length && out[out.length - 1]?.length === 0) out.pop();
    return out;
  }

  private write(book: Book, rangeText: string, values: Cell[][]): void {
    const { sheet, row, col } = this.parse(book, rangeText);
    values.forEach((vals, i) => {
      while (sheet.rows.length < row + i) sheet.rows.push([]);
      const target = sheet.rows[row - 1 + i] ?? [];
      vals.forEach((c, j) => {
        while (target.length < col - 1 + j) target.push('');
        target[col - 1 + j] = c;
      });
      sheet.rows[row - 1 + i] = target;
    });
  }

  // ---- Drive ----

  private drive(url: URL, method: string, init: RequestInit): Response {
    this.count.drive += 1;
    const path = url.pathname.replace('/drive/v3', '');
    if (path === '/files' && method === 'GET') {
      const q = url.searchParams.get('q') ?? '';
      const name = /name='((?:[^'\\]|\\.)*)'/.exec(q)?.[1]?.replace(/\\'/g, "'");
      const parent = /'([^']+)' in parents/.exec(q)?.[1];
      const hit = [...this.files.values()].filter(
        (f) =>
          f.name === name &&
          (!parent || f.parents.includes(parent)) &&
          f.mime === 'application/vnd.google-apps.folder',
      );
      return json({ files: hit.map((f) => ({ id: f.id })) });
    }
    if (path === '/files' && method === 'POST') {
      const b = JSON.parse(String(init.body)) as { name: string; mimeType: string; parents?: string[] };
      const id = this.createFolder(b.name, b.parents?.[0]);
      return json({ id });
    }
    const one = /^\/files\/([^/]+)$/.exec(path);
    if (one) {
      const id = one[1] ?? '';
      if (method === 'DELETE') {
        if (!this.files.delete(id)) return json({ error: { message: 'File not found' } }, 404);
        return new Response(null, { status: 204 });
      }
      const f = this.files.get(id);
      if (!f) return json({ error: { message: 'File not found' } }, 404);
      if (url.searchParams.get('alt') === 'media') return new Response(new Uint8Array(f.data));
      const b = this.books.get(id);
      return json({
        id,
        modifiedTime: new Date(1_700_000_000_000 + (b?.modified ?? 0) * 1000).toISOString(),
        version: String(b?.modified ?? 1),
      });
    }
    return json({ error: { message: 'Not found' } }, 404);
  }

  createFolder(name: string, parent?: string): string {
    const id = this.id('folder-');
    this.files.set(id, {
      id,
      name,
      parents: parent ? [parent] : [],
      mime: 'application/vnd.google-apps.folder',
      data: Buffer.alloc(0),
    });
    return id;
  }

  /** Resumable uploads that have been started: the file's name waits here until its bytes arrive. */
  private started = new Map<string, { name: string; parents: string[]; mime: string }>();

  private upload(url: URL, method: string, init: RequestInit): Response {
    this.count.drive += 1;
    if (url.searchParams.get('uploadType') === 'resumable') {
      if (method === 'POST') {
        const meta = JSON.parse(String(init.body)) as { name: string; parents: string[] };
        const key = this.id('upload-');
        this.started.set(key, {
          ...meta,
          mime: new Headers(init.headers).get('x-upload-content-type') ?? 'application/octet-stream',
        });
        const location = `${fakeEndpoints.upload}/files?uploadType=resumable&upload_id=${key}`;
        return new Response(null, { status: 200, headers: { location } });
      }
      const meta = this.started.get(url.searchParams.get('upload_id') ?? '');
      if (!meta) return json({ error: { message: 'Upload not found' } }, 404);
      const id = this.id('file-');
      this.files.set(id, { id, ...meta, data: Buffer.from(init.body as Uint8Array) });
      return json({ id });
    }
    const raw = Buffer.from(init.body as Uint8Array);
    // Google documents this kind of upload for files up to 5 MB.
    if (raw.length > 5 * 1024 * 1024 + 2000) return json({ error: { message: 'Request too large' } }, 413);
    const text = raw.toString('latin1');
    const boundary = /--(yogyatha-[a-z0-9]+)/.exec(text)?.[1] ?? '';
    const parts = text.split(`--${boundary}`).slice(1, -1);
    const [metaPart = '', dataPart = ''] = parts;
    const meta = JSON.parse(metaPart.split('\r\n\r\n')[1]?.replace(/\r\n$/, '') ?? '{}') as {
      name: string;
      parents: string[];
    };
    const mime = /content-type: ([^\r\n]+)/i.exec(dataPart)?.[1] ?? 'application/octet-stream';
    const bodyStart = dataPart.indexOf('\r\n\r\n') + 4;
    const data = Buffer.from(dataPart.slice(bodyStart, dataPart.length - 2), 'latin1');
    const id = this.id('file-');
    this.files.set(id, { id, name: meta.name, parents: meta.parents, mime, data });
    return json({ id });
  }
}
