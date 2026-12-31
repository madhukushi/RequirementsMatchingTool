# 06 Build plan

Work one phase at a time. At the end of each phase: run `pnpm lint`, `pnpm typecheck`, `pnpm test`, start the app, and check every item under "Done when". Then wait for approval.

Phases 1 to 6 give a usable app with demo data. Phases 7 to 10 add workflow, matching, AI and sync settings. Phase 11 prepares the release.

**Build order (docs/07 section F):** after Phase 5, build **Phase 10 (Google Sheets, sign-in, Files and sync)** next, then Phases 6, 7, 8 and 9, then 11. Phase numbers stay the same so that references to them still work. The reason: real shared data should exist before the screens that depend on it, and Sheets speed and quota problems should be found early.

## Phase 0: Project setup

- Create the repo structure from `docs/04-architecture.md`. Electron, React, TypeScript strict, Vite, pnpm, ESLint, Prettier, Vitest, Playwright.
- Add scripts: `dev`, `build`, `lint`, `typecheck`, `test`, `e2e`, `package`.
- Add the secure Electron defaults and a typed preload bridge with one example call.
- Add a GitHub Actions workflow that runs lint, typecheck and tests.

**Done when**: `pnpm dev` opens a window that shows "Hello" from the renderer and a value from the main process through `window.api`. CI passes.

## Phase 1: Design system and app shell

- Bundle Hind Madurai. Create `tokens.ts` and `tokens.css` from `docs/02-screens-and-design.md`.
- Build components: Button, Field, Toggle, PartyTag, FileTag, NavItem, Chip, SegmentedSwitch, Dialog, Tabs, Table.
- Build the app shell: title bar (AI search bar and sync status as placeholders), left navigation, routing between empty pages. Admin items hidden for staff.
- Add a `/design` page that shows every component in every state, to compare with Figma.

**Done when**: the shell matches Figma node `3:125` outside the form area. The `/design` page shows all component variants. Keyboard focus is visible everywhere.

## Phase 2: Data layer and local storage

- Types, Zod schemas, sample data, default forms (`src/shared`).
- `LocalCache` with SQLite tables and the outbox. A `MemoryAdapter` that implements `StorageAdapter` for tests and demo mode.
- `SyncEngine` with push, pull and conflict errors, tested with `MemoryAdapter`.
- IPC handlers: requirements, call notes, lists, forms, session.

**Done when**: unit tests cover create, update, soft delete, restore, offline queue and conflict. Demo mode loads 30 sample requirements.

## Phase 3: Requirement form (Buyer, Seller, Builder)

- `FormRenderer` that draws any `FormDefinition` with all input types in `docs/03-data-model.md`.
- Contact and Alternate contact with the 10-digit check.
- Location and Builder auto-match with suggestion lists, counts and "Keep as typed".
- Party switch that changes the form. Header with Stage and Handled by.
- Call notes panel (add, edit, delete). Save and Save changes behaviour. Matches strip (placeholder text for now).
- New requirement screen with empty states.

**Done when**: screens 1A, 1B, 1C, 7 and 10 match Figma. Typing "Vel" shows the three suggestions and the keep option. "90030 001" shows the 8-digit error. Save keeps a draft after restarting the app. Save changes adds the record to the outbox.

## Phase 4: List, delete and restore

- Requirements table with filters, search, selection and virtual scrolling.
- View, Edit and Delete icons. Delete dialog (screen 8). Soft delete. Admin restore view (in Form settings or a Recycle tab).
- Excel import with column mapping and an error list. Excel export.
- Added after review (docs/07 section F): duplicate mobile-number warning on the form and in the import, import Stop and Undo, a confirmation for large imports, a daily local backup, a follow-up date with Due today and Overdue filters, copy number and WhatsApp link on the list, remembered list filters, a demo-mode banner, and a count of waiting changes when offline. None of these has a Figma design.

**Done when**: screen 2 and screen 8 match Figma. 20,000 sample rows scroll smoothly. Filters and search answer within 200 ms. Import rejects bad numbers with a downloadable list.

## Phase 5: Admin form settings

- Form fields screen: pick form, drag to reorder, Required and Shown toggles, side panel, locked fields.
- Add a field dialog with all 12 input types.
- Dropdown lists screen: edit options, reorder, usage counts, allow-new toggle, pending areas review, replace-before-delete.
- Draft and Publish with the "N changes not published" counter. Preview form. Audit log entries.

**Status:** approved and complete. Decisions are in docs/07 section G.

**Done when**: screens 11, 12 and 13 match Figma. Adding "Loan status" (Dropdown) to the Buyer form and publishing makes it appear on the Buyer form without code changes. Hiding a field keeps its saved data. Staff cannot reach these screens, even by calling the IPC handlers.

## Phase 6: Photos

- Add photos (button and drag and drop), thumbnails, caption editing, replace, delete, reorder. Up to 10 per record, 10 MB each.
- Photo viewer (screen 9). Thumbnails created in the main process.
- Store in the shared Drive folder through the adapter (memory adapter stores on disk in demo mode).

**Done when**: screen 9 matches Figma. Photos survive restarting the app. A failed upload keeps the photo in the queue and shows a retry.

**Status:** approved and complete. Decisions are in docs/07 section I.

## Phase 7: Workflow board

- Counters and five stage columns, drag to change stage, waiting-on states, filters.
- Moving to Closed asks to confirm and sets "Sale registered".

**Done when**: screen 3 matches Figma. Dragging a card changes the stage in the form and in the list. Counters match the data.

**Status:** approved and complete. Decisions are in docs/07 section K.

## Phase 8: Matches

- `MatchService` rules from `docs/05-ai-and-file-search.md` section 5, with the properties table filled from sample spreadsheets.
- Matches screen and the strip on the forms. Check again, Open file, Plan site visit.

**Done when**: screen 4 matches Figma. The 12-property test set returns the expected scores, order and reasons. Empty state works.

**Status:** approved and complete. Decisions are in docs/07 section L. The properties table is filled only from sample rows until the Phase 9 indexer exists.

## Phase 9: File indexer and Ask AI

- Indexer with extractors, FTS5, folder watcher, progress and pause.
- Shared index files and searching other computers' indexes.
- `AiProvider`, `ClaudeProvider`, `AskService`, JSON answer validation, source list.
- AI search bar (`Ctrl+K`) and Ask AI page (screen 5). Keyword-only fallback.

**Done when**: screen 5 matches Figma. Asking for land near Sholinganallur on the sample files returns the right rows with sources. Turning the network off shows keyword results with the notice. An offline computer is named in the warning.

**Status:** in two steps. 9a (indexer, Change folders, keyword search, properties from spreadsheets) and 9b (Ask AI page, Ctrl+K bar, a free AI on each PC instead of Claude) are approved and complete. Ask AI has not been tried with a real model yet. Decisions are in docs/07 sections M and N.

## Phase 10: Files and sync, shared storage

- `GoogleSheetsAdapter`, `GoogleDriveAdapter` and OneDrive workbook adapter. Provider-specific OAuth, connection test, Sync now, status in the title bar.
- Files and sync screen (screen 6): admins can choose Google Sheets, a Google Drive folder, or a shared OneDrive Excel workbook; computers table, Change folders, Add a computer.
- Conflict dialog.

**Status:** approved and implemented. Provider setup creates a fresh store only when the selected location is empty; changing providers does not migrate data. Microsoft sign-in requires `YOGYATHA_MICROSOFT_CLIENT_ID`. Real provider sign-in and two-computer operation still need release-credential validation. Decisions are in docs/07 section H. Not built here: the AI key step of the wizard (Phase 8) and "Change folders" (Phase 9).

**Done when**: two copies of the app on two computers see each other's changes within a minute. Editing the same record on both opens the conflict dialog. The app works offline and catches up afterwards.

## Phase 11: Polish and release

- Accessibility pass, keyboard shortcuts, empty and error states on every screen.
- Performance pass with 20,000 requirements and 100,000 chunks.
- End-to-end tests for the five main journeys: create a buyer, edit and add notes, delete and restore, admin adds a field and publishes, ask AI.
- Windows installer, app icon, version number, a short user guide.

**Done when**: all end-to-end tests pass on a clean Windows machine and the installer works.

**Status:** approved. All tests pass on the development PC and the practice installer installs and uninstalls there. Not yet tried on a clean Windows machine.

## Always

- Match the Figma design. State any difference you had to make and why.
- Add or update tests with every change.
- Keep `docs/` in sync: if you change behaviour, update the matching file in the same pull request.
