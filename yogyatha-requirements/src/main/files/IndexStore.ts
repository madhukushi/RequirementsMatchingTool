import { basename } from 'node:path';
import Database from 'better-sqlite3';
import type { IndexedExtension, SearchHit } from '../../shared/files';
import { fileTypeOf } from '../../shared/files';
import type { StoredProperty } from '../../shared/properties';
import { stripContacts } from '../../shared/sanitize';
import type { Chunk } from './chunk';

export interface Passage extends SearchHit {
  text: string;
}

export type FileStatus = 'indexed' | 'needsOcr' | 'unreadable' | 'tooBig';

export interface FileRow {
  id: number;
  path: string;
  size: number;
  modifiedAt: number;
  hash: string;
  ext: IndexedExtension;
  status: FileStatus;
}

/** Raise this when the readers or chunks change. */
const indexVersion = 2;

const schema = `
create table if not exists files (
  id integer primary key, path text not null unique, size integer not null, modifiedAt integer not null,
  hash text not null, ext text not null, status text not null, indexedAt text not null
);
create table if not exists chunk_rows (
  id integer primary key, fileId integer not null, location text not null, text text not null,
  name text not null
);
create index if not exists chunk_rows_by_file on chunk_rows (fileId);
create virtual table if not exists chunks using fts5(
  text, name, content='chunk_rows', content_rowid='id', tokenize='unicode61 remove_diacritics 2'
);
create trigger if not exists chunk_rows_ai after insert on chunk_rows begin
  insert into chunks (rowid, text, name) values (new.id, new.text, new.name);
end;
create trigger if not exists chunk_rows_ad after delete on chunk_rows begin
  insert into chunks (chunks, rowid, text, name) values ('delete', old.id, old.text, old.name);
end;
create table if not exists file_properties (fileId integer not null, body text not null);
create index if not exists file_properties_by_file on file_properties (fileId);
create table if not exists meta (key text primary key, value text not null);
`;

/** Words that say nothing about what to look for. Left in, they would hide good answers. */
const smallWords = new Set(
  (
    'a an and any are at be by can do does for find from get give has have how i in is it list me my near of on or ' +
    'our please show tell that the there these to us we what when where which who with you'
  ).split(' '),
);

/**
 * The search index of this computer: one row per file, its text in chunks (SQLite FTS5), the property rows found in
 * spreadsheets, and the settings (folders, consent, pause). It is a separate file from the shared-data copy, because the
 * files are on this PC whichever shared database is open.
 */
export class IndexStore {
  private constructor(private readonly db: Database.Database) {}

  static open(path: string): IndexStore {
    const db = new Database(path);
    db.pragma('journal_mode = WAL');
    db.exec(schema);
    // When the way files are read changes, what was read before is dropped and the next scan reads the files again.
    if (db.pragma('user_version', { simple: true }) !== indexVersion) {
      db.exec('delete from chunk_rows; delete from file_properties; delete from files;');
      db.pragma(`user_version = ${indexVersion}`);
    }
    return new IndexStore(db);
  }

  close(): void {
    this.db.close();
  }

  // ---- settings ----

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

  folders(): string[] {
    const raw = this.getMeta('folders');
    return raw ? (JSON.parse(raw) as string[]) : [];
  }

  setFolders(paths: readonly string[]): void {
    this.setMeta('folders', JSON.stringify(paths));
  }

  // ---- files ----

  fileByPath(path: string): FileRow | undefined {
    return this.db.prepare('select * from files where path = ?').get(path) as FileRow | undefined;
  }

  allPaths(): { id: number; path: string }[] {
    return this.db.prepare('select id, path from files').all() as { id: number; path: string }[];
  }

  /** Saves a file and replaces its text and property rows in one step, so a search never sees half a file. */
  saveFile(
    row: Omit<FileRow, 'id'>,
    chunks: readonly Chunk[],
    properties: readonly StoredProperty[],
    at: string,
  ): void {
    const write = this.db.transaction(() => {
      const old = this.fileByPath(row.path);
      if (old) this.deleteById(old.id);
      const { lastInsertRowid } = this.db
        .prepare(
          'insert into files (path, size, modifiedAt, hash, ext, status, indexedAt) values (?, ?, ?, ?, ?, ?, ?)',
        )
        .run(row.path, row.size, row.modifiedAt, row.hash, row.ext, row.status, at);
      const id = Number(lastInsertRowid);
      // The file name is searched too: "land" finds the rows of "Land list 2026.xlsx".
      const name = stripContacts(basename(row.path));
      const insertChunk = this.db.prepare(
        'insert into chunk_rows (fileId, location, text, name) values (?, ?, ?, ?)',
      );
      for (const c of chunks) insertChunk.run(id, c.location, c.text, name);
      const insertProperty = this.db.prepare('insert into file_properties (fileId, body) values (?, ?)');
      for (const p of properties) insertProperty.run(id, JSON.stringify(p));
    });
    write();
  }

  /** The file is unchanged but was touched (its modified time changed), so only the time is saved. */
  touch(id: number, modifiedAt: number): void {
    this.db.prepare('update files set modifiedAt = ? where id = ?').run(modifiedAt, id);
  }

  removePath(path: string): void {
    const row = this.fileByPath(path);
    if (row) this.deleteById(row.id);
  }

  removeId(id: number): void {
    this.deleteById(id);
  }

  private deleteById(id: number): void {
    const run = this.db.transaction(() => {
      this.db.prepare('delete from chunk_rows where fileId = ?').run(id);
      this.db.prepare('delete from file_properties where fileId = ?').run(id);
      this.db.prepare('delete from files where id = ?').run(id);
    });
    run();
  }

  counts(): { byStatus: Record<string, number>; byExt: Record<string, number>; total: number } {
    const status = this.db.prepare('select status, count(*) as n from files group by status').all() as {
      status: string;
      n: number;
    }[];
    const ext = this.db
      .prepare("select ext, count(*) as n from files where status = 'indexed' group by ext")
      .all() as { ext: string; n: number }[];
    return {
      byStatus: Object.fromEntries(status.map((s) => [s.status, s.n])),
      byExt: Object.fromEntries(ext.map((e) => [e.ext, e.n])),
      total: status.reduce((n, s) => n + s.n, 0),
    };
  }

  /** Files read under one folder. */
  countUnder(folder: string): number {
    const prefix =
      folder.endsWith('\\') || folder.endsWith('/') ? folder : `${folder}${pathSeparator(folder)}`;
    return (
      this.db
        .prepare("select count(*) as n from files where status = 'indexed' and substr(path, 1, ?) = ?")
        .get(prefix.length, prefix) as { n: number }
    ).n;
  }

  properties(): StoredProperty[] {
    return (
      this.db.prepare('select body from file_properties order by fileId, rowid').all() as { body: string }[]
    ).map((r) => JSON.parse(r.body) as StoredProperty);
  }

  // ---- search ----

  /**
   * Keyword search. Text with every word comes first, then text with some of them, best first. Small words such as
   * "near" are left out, and the last word may be only the start of a word.
   */
  search(query: string, limit: number, computerName: string): SearchHit[] {
    // Built field by field, so the whole text of a chunk stays in the main process.
    return this.passages(query, limit, computerName).map(({ text: _text, ...hit }) => hit);
  }

  /** The same search with the full text of each piece, for the AI. Main process only. */
  passages(query: string, limit: number, computerName: string): Passage[] {
    const all = query.match(/[\p{L}\p{N}]+/gu) ?? [];
    const useful = all.filter((w) => !smallWords.has(w.toLowerCase()));
    const words = useful.length ? useful : all;
    if (words.length === 0) return [];
    const terms = words.map((w, i) => (i === words.length - 1 ? `"${w}"*` : `"${w}"`));
    const hits = this.match(terms.join(' AND '), limit, computerName);
    if (hits.length >= limit || terms.length === 1) return hits.map((h) => h.hit);
    const found = new Set(hits.map((h) => h.id));
    const partial = this.match(terms.join(' OR '), limit + hits.length, computerName).filter(
      (h) => !found.has(h.id),
    );
    return [...hits, ...partial].slice(0, limit).map((h) => h.hit);
  }

  private match(expression: string, limit: number, computerName: string): { id: number; hit: Passage }[] {
    const rows = this.db
      .prepare(
        `select c.id as id, c.fileId as fileId, c.location as location, c.text as text, f.path as path, f.ext as ext,
                snippet(chunks, 0, '', '', '…', 24) as snippet
         from chunks join chunk_rows c on c.id = chunks.rowid join files f on f.id = c.fileId
         where chunks match ? order by bm25(chunks, 1.0, 0.5) limit ?`,
      )
      .all(expression, limit) as {
      id: number;
      text: string;
      fileId: number;
      location: string;
      path: string;
      ext: IndexedExtension;
      snippet: string;
    }[];
    return rows.map((r) => ({
      id: r.id,
      hit: {
        fileId: r.fileId,
        fileName: basename(r.path),
        fileType: fileTypeOf(r.ext),
        location: r.location,
        snippet: r.snippet,
        text: r.text,
        computerName,
      },
    }));
  }

  /** The saved path of a file, for the main process to open. */
  pathOf(id: number): string | undefined {
    return (this.db.prepare('select path from files where id = ?').get(id) as { path: string } | undefined)
      ?.path;
  }
}

const pathSeparator = (p: string): string => (p.includes('\\') ? '\\' : '/');
