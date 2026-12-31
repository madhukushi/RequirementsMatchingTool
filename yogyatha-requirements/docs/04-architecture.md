# 04 Architecture

## 1. Stack

| Layer          | Choice                                                                                                            |
| -------------- | ----------------------------------------------------------------------------------------------------------------- |
| Shell          | Electron (latest stable), Windows 10 and 11 first                                                                 |
| UI             | React 18, TypeScript (strict), Vite, CSS variables from the design tokens                                         |
| State          | Zustand (UI state), TanStack Query (data loading and caching)                                                     |
| Forms          | React Hook Form with Zod schemas generated from `FormDefinition`                                                  |
| Lists          | TanStack Table with virtual scrolling                                                                             |
| Local storage  | SQLite using `better-sqlite3` (cache, offline queue, file index)                                                  |
| Shared storage | Google Sheets API, Google Drive API, Microsoft Graph / Excel workbook                                              |
| Auth           | Google and Microsoft OAuth 2.0 for desktop with PKCE, system browser, refresh token in `safeStorage`               |
| File reading   | `pdfjs-dist` (PDF), `mammoth` (DOCX), `exceljs` (XLSX), a PPTX reader (unzip and parse XML), plain read (MD, TXT) |
| Search         | SQLite FTS5 for keywords; optional embeddings later                                                               |
| AI             | A provider interface (`AiProvider`). Default adapter calls the Claude API from the main process.                  |
| Tests          | Vitest, React Testing Library, Playwright for Electron                                                            |
| Packaging      | `electron-builder`, Windows NSIS installer                                                                        |

Do not add libraries outside this list without asking.

## 2. Folder structure

```
yogyatha-requirements/
  .github/copilot-instructions.md
  docs/                       (these files)
  src/
    main/                     Electron main process (trusted code)
      index.ts                window, menu, app start
      ipc/                    typed handlers, one file per area
      storage/
        StorageAdapter.ts     the interface
        GoogleSheetsAdapter.ts
        LocalCache.ts         SQLite cache and offline queue
        SyncEngine.ts         push, pull, conflicts
      auth/                   OAuth, token storage
      files/
        Indexer.ts            watches folders, extracts text
        extractors/           pdf.ts, docx.ts, xlsx.ts, pptx.ts, md.ts
        FileIndex.ts          SQLite FTS5
      ai/
        AiProvider.ts         the interface
        ClaudeProvider.ts
        AskService.ts         builds answers with sources
        MatchService.ts       requirement to property matching
    services/                 business rules behind the IPC handlers (roles, drafts, Waiting on, publish, purge)
      RequirementsService.ts  CallNotesService.ts  ListsService.ts  FormsService.ts  SessionService.ts
      seed.ts                 demo-mode sample data
    backend.ts                builds cache, adapter, sync engine and services at start-up
    preload/
      index.ts                the only bridge, exposes typed `window.api`
    renderer/                 React app (untrusted code)
      App.tsx
      routes.tsx
      components/             Button, Field, Toggle, PartyTag, FileTag, Dialog, ...
      screens/
        requirements/         list, form, notes, photos
        workflow/
        matches/
        ask-ai/
        files-sync/
        admin/                form-fields, dropdown-lists
      forms/                  FormRenderer, field components per input type
      styles/                 tokens.ts, tokens.css, global.css
      strings.ts
    shared/                   used by both sides
      types.ts
      schemas.ts              Zod schemas
      defaultForms.ts
      sampleData.ts
  tests/
    unit/  e2e/
```

## 3. Process boundaries

- The **renderer** draws the UI. It has no Node access and holds no secrets.
- The **preload** exposes a small typed API (`window.api.requirements.list(...)`, `window.api.forms.publish(...)`). Every call is validated with Zod in the main process.
- The **main** process owns storage, sync, files, AI and secrets.
- Long work (file indexing, large imports, matching) runs in a worker thread (`worker_threads`) so the window never freezes.

## 4. Storage

### StorageAdapter

```ts
export interface StorageAdapter {
  readonly kind: 'googleSheet' | 'googleDrive' | 'oneDrive';
  connect(): Promise<void>;
  health(): Promise<{ ok: boolean; message?: string }>;

  list<T extends BaseRecord>(table: TableName, opts?: { since?: string }): Promise<T[]>;
  get<T extends BaseRecord>(table: TableName, id: string): Promise<T | null>;
  create<T extends BaseRecord>(table: TableName, row: Omit<T, 'version'>): Promise<T>;
  update<T extends BaseRecord>(table: TableName, row: T): Promise<T>; // throws ConflictError
  softDelete(table: TableName, id: string, by: string): Promise<void>;
  restore(table: TableName, id: string): Promise<void>;

  putFile(path: string, data: Buffer, mime: string): Promise<{ fileId: string }>;
  getFile(fileId: string): Promise<Buffer>;
  deleteFile(fileId: string): Promise<void>;
}
```

`update` compares `version`. If the stored version is higher than the one sent, throw `ConflictError` with the stored row. The caller shows the conflict dialog.

### Google Sheets adapter details

- One spreadsheet, one tab per table (names in `docs/03-data-model.md`). Row 1 is the header. Do not rely on column order: read the header and map by name.
- Use batch reads and writes (`values.batchGet`, `values.batchUpdate`). Respect the API quota: no more than one read per table every 30 seconds.
- Find rows by `id` using a cached index (`id` to row number). Rebuild the index on every full pull. Write rows by looking up the current row number again just before writing.
- Updating a row: read it, compare `version`, write version + 1. Use a short retry (three tries, growing wait) when the API says the quota is exceeded.
- Photos go to Google Drive in `Yogyatha/Photos/<record number>/`. Keep a small thumbnail beside the original.
- On this PC the files live in `photos/` (demo) or `photos-<sheet>/` next to the local database (`PhotoStore`, named by photo id). A photo shows from there first, so it works offline. A picture added on another computer is downloaded into the same folder the first time it is opened.
- Thumbnails (312 by 208 JPEG, cut to the box shape, turned by the picture's EXIF note) are made in the main process (`electronImageTools`). The renderer gets pictures as data URLs through `photos.image`, never a path.
- The sync engine has two hooks for this: `prepare` uploads a new photo's files before its row is sent (a photo is never batched), and `afterDelete` removes the files of a deleted photo.
- JSON columns (`data`, `published`, `draft`, `aliases`, `meta`) are stored as text. Values are written as they are (`RAW`), so a phone number stays text and `=SUM(...)` is never run.
- A new field on a record adds a column to the header, so new fields such as `followUpOn` need no change to the Sheet by hand. Columns the app does not know are left alone.
- Two extra tabs: `Computers` (one row per computer, updated at most every 5 minutes) and `Settings` (`folderId`, so a second computer finds the Drive folder from the Sheet link).
- `createMany` writes a run of new rows in one request. The sync engine uses it for up to 200 creates in a row, because Google allows about 60 writes a minute for each person.
- A pull asks Drive for the Sheet's modified time first and re-reads a tab only if it changed. It also re-reads rows from the last 5 minutes, so a computer with a slow clock cannot hide a change.
- Requests that Google refuses for quota are tried again after 1, 3 and 8 seconds, then count as offline. A refused sign-in (401 twice) is "sign in again".
- Sign-in is OAuth with PKCE in the system browser and a loopback address. Only the refresh token is kept, encrypted with `safeStorage` (`google-token.bin`). Which Sheet is used is in `connection.json`, which holds no secret.

### Google Drive and OneDrive adapters

- Google Drive stores records as JSON files in per-table subfolders and binary assets in the shared folder. It uses record versions and ETags for safe updates.
- OneDrive stores the record tables, computers and chunked binary assets in worksheets of a shared `.xlsx` workbook. Workbook writes compare Graph ETags and use `If-Match`; a stale workbook is retried or reported as a conflict.
- OneDrive sign-in uses OAuth authorization code with PKCE, a loopback callback and delegated Graph scopes. Its refresh token is encrypted in `oneDrive-token.bin`; `storage.json` remembers the workbook item ID and optional drive ID, but contains no credential or sharing link.
- A user can paste a Microsoft HTTPS sharing link to an `.xlsx` workbook or create a new workbook in their OneDrive root. A new empty store is initialized with the first admin; a populated workbook is never seeded over. Each provider keeps its own local cache and provider switching does not migrate records.

### Local cache and offline queue

- SQLite mirrors every table. The UI always reads from SQLite, so screens open fast and work offline.
- Every create, update and delete first writes to SQLite and to an `outbox` table (`id`, `table`, `op`, `payload`, `attempts`, `createdAt`).
- `SyncEngine` runs every 30 seconds and when the user presses Sync now or Save changes: push the outbox in order, then pull rows changed since the last sync (`updatedAt` greater than the stored cursor).
- Status in the title bar: `Shared database up to date`, `Syncing...`, `Offline, 3 changes waiting`, `Sync problem, tap for details`.
- `Save` writes only to the SQLite `drafts` table (not the outbox), with the version the draft began on. `Save changes` writes the record and adds it to the outbox, then deletes the draft. A draft whose base version differs from the record's version is stale: warn before `Save changes`.
- Edits to a record whose last queued change has not been pushed are merged into that outbox entry, which keeps the first base version.
- If a sync is requested while one is running, one more pass runs straight after, so an edit made mid-sync is not left waiting for the next 30-second run.
- Demo mode (a build that is not a release, with no Sheet chosen) uses `MemoryAdapter`, saved to `demo-shared-database.json` beside the cache. A release build (`YOGYATHA_RELEASE=1`) leaves the sample data out.

### Conflicts

When a push fails with `ConflictError`, open a dialog that shows both versions side by side, field by field, with three choices: Keep mine, Use theirs, Merge (pick per field). Never overwrite silently.

Attached files (the builder's brochure) work like photos: a copy in `files/` in the app's data folder, uploaded by the sync engine before its record. The main process picks and opens them; the renderer never names a path.

## 5. Authentication and roles

- Sign in with Google or Microsoft (the company account) using OAuth in the system browser. Store refresh tokens with Electron `safeStorage`.
- The `Users` tab decides the role by email address. Unknown emails get no access.
- The renderer asks `window.api.session.current()` for `{ user, role }` and hides admin screens for staff. The main process enforces the role on every admin call. Do not rely on hidden buttons for security.

## 6. Security checklist

- `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true` for the renderer.
- Content Security Policy: no remote scripts, no `eval`. Images only from `app://`, `data:` and the Drive thumbnail host.
- Open external links (map links) only after checking they start with `https://`, and open them in the default browser with `shell.openExternal`.
- Validate and limit file names and sizes before upload (images only for photos, 10 MB each).
- Never log phone numbers, tokens or the AI key.
- Auto-update only from the project's own signed release feed (later phase).

## 7. Performance rules

- Virtualise any list longer than 50 rows.
- Debounce search and auto-match typing by 150 ms and answer from SQLite, never from the network.
- Load photo thumbnails lazily.
- Index files in a worker with low priority and a pause button.

## 8. Logging and errors

- One log file per day in the app data folder, 14 days kept. No personal data.
- Show friendly messages. Keep technical details behind a "Show details" link in the error dialog.
- Every IPC handler returns `{ ok: true, data }` or `{ ok: false, code, message }`.
