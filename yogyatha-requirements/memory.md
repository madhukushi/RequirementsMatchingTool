# Yogyatha Requirements Tracker: progress notes

Last updated: 2026-12-29. Read this first when you resume work.

## Where things are

- App: `yogyatha-requirements/` (Electron, React 18, TypeScript). Its own git repo on `master`, no remote.
- Kit with the prompts and docs: `yogyatha-copilot-kit/yogyatha-kit/` (`PROMPTS.md`, `docs/01` to `docs/07`).
- Figma reference images: `Yogyatha Requirements Tracker - Desktop App (1)/`.
- The outer folder `RequirementsMatchingTool` is a second git repo on `main` that also tracks the app files (commit `aa8370a`).
- `docs/07-decisions.md` overrides docs 01 to 06.

## How we work

One phase at a time. Short plan, build, then unit tests plus one Playwright test. Run `pnpm lint`, `pnpm typecheck`, `pnpm test`. Report pass or fail for each "Done when" item. Stop and wait for approval. Commit only when asked.

## Done

- Phase 0 to 2: project setup, design system and shell, data layer (cache, outbox, sync engine, demo storage).
- Phase 3: requirement form (view, edit, call notes, locked Name, provisional numbers).
- Phase 4, built so far:
  - Requirements list (screen 2): filters, search, selection, scrolling that draws only visible rows.
  - View, Edit and Delete icons. Delete dialog (screen 8) and soft delete.
  - Admin "Deleted (N)" dialog to restore records.
  - Excel import (column mapping, preview, rejected-rows file) and Excel export.
  - Speed: list, filter and search on 20,000 rows under 200 ms in the service.
- Latest checks (before today's edits): lint clean, typecheck clean, 193 unit tests passing.
- Commits: app repo `8696f5a`, outer repo `aa8370a`.

## Done 2026-12-24

- Phase 4 finished and reported: 20,000-row e2e fixed and passing, quit-time crash fixed (`SyncEngine.shutdown`), import 132 s down to about 27 s, sync works in 20 ms slices.
- Product review done (`improvements.md`) and the owner answered the four open questions (see docs/07 section F): warn on duplicates, export open to everyone, add the follow-up date, move Phase 10 earlier.
- Built from the review: duplicate-number warning (form and import), import Stop / Undo / large-import confirmation, daily local backup (last 7), follow-up date with Due today and Overdue chips, copy number and WhatsApp on list rows, remembered list filters, wider search, demo-mode banner, waiting-changes count when offline.
- Docs updated: docs/03 (new fields), docs/06 (build order), docs/07 section F.
- Checks: lint clean, typecheck clean, 213 unit tests pass, all 8 e2e tests pass.

## Phase 6 status

- Built: photos on the form (two thumbnails, caption, edit and delete icons, drop box, Add and View photos), photo viewer (screen 9) with Replace, Delete, Add photos and reorder, upload queue with Retry, photos on a new requirement kept with the draft. Decisions in docs/07 section I.
- Checks: lint, typecheck, prettier clean; 374 unit tests; build ok; 14 of 14 e2e tests pass (real Electron thumbnails, EXIF turning, restart).
- Screenshots compared with Figma 9 and 1A (`.shots/9-photo-viewer.png`, `.shots/1A-photos-row.png`, written by `tests/e2e/photos.spec.ts`).

## Phase 7 status

- Built: Workflow board (screen 3): three counters, one column per active stage, cards with party, name, property and area, waiting-on line (red for the MD, green tick "Sale registered" in Closed) and handler. Drag a card, or Alt+Left/Right on it, to change the stage. Moving to Closed asks first. Time range and team member filters. New service call `moveStage`. Decisions in docs/07 section K.
- Checks: lint, typecheck, prettier clean; 392 unit tests; build ok; e2e drag test in `tests/e2e/workflow.spec.ts` writes `.shots/3-workflow.png`.
- Phases 6 and the small improvements (provisional number, Waiting on filter, sync problem count) are committed; kit docs synced after Phase 6.

## Phase 8 status

- Built: Matches screen (screen 4) for a buyer (properties that fit) and for a seller or builder (open buyers that fit, no Figma design), the strip on the forms, Check again, Wrong match (and Show again), Open file, Plan site visit. Rules are in `src/shared/matchRules.ts`, saved results and the `properties` table are local to this PC (`LocalCache`). Decisions in docs/07 section L.
- The properties table is filled only from the 12 sample rows (demo mode and tests). Phase 9's indexer will fill the real one. A release build has no sample rows, so Matches shows "No property files to check yet" until then.
- Checks: lint, typecheck, prettier clean; 450 unit tests; build ok; e2e `tests/e2e/matches.spec.ts` writes `.shots/4-matches.png`. The 20,000-row e2e failed once in a full run (sync took over 240 s) and passed alone (3.7 min).
- Approved and committed.

## Phase 11 status (approved and committed 2026-12-29)

- Built: brochure file, accessibility audit and fixes, Ctrl+S, Try again on every screen, five journeys, speed test with 100,000 chunks (`tests/unit/scale.test.ts`), app icon, version 1.0.0, two installers (`scripts/package.mjs`), `docs/user-guide.md`. Decisions in docs/07 section O.
- `pnpm package` makes the practice installer. `pnpm package:release` makes the real one; it refuses without the Google client id and secret in `.env`, or if sample data is found in the build. The real build has no `/design` page.
- Checks: 540 unit tests; 28 of 28 e2e tests; folders, journeys and photos also pass on the packaged app (`YOGYATHA_E2E_EXE`); practice installer installed, started and uninstalled on this PC. The real build was tried with a made-up client id (opens on Google sign-in), then deleted.
- Not possible here: a clean Windows machine, a real Google sign-in, Ask AI with the real Ollama model.
- Enter does not submit the requirement form (docs/07 section O). The owner was told and approved the phase.
- Waiting on the owner: Google client details in `.env`; a code-signing certificate.

## Pending

Phases 0 to 11 are approved and committed. Commit only when asked (two repos: `yogyatha-requirements` on master, outer `RequirementsMatchingTool` on main).

Before staff use the real app:

1. Try the practice installer on a clean Windows PC (the one Phase 11 check that could not be done here).
2. Owner: Google client id and secret in `.env` (see `.env.example`). Never in chat.
3. Build the real installer (`pnpm package:release`), then try it with a real Google sign-in, a real Sheet and a second computer. Until now only a fake Google was used.
4. Try Ask AI with the real Ollama model on an office PC.
5. A code-signing certificate, so Windows stops warning at install.

Not built, only if the owner asks (from `improvements.md`): reports for the MD, admin view of the audit log, named saved views, saved import mappings, CSV import, more than one admin, Tamil text. Its status notes for Workflow, Matches, Ask AI and packaging are older than Phases 7 to 11.

Kit docs 01 to 07 were synced with the app docs on 2026-12-29. `docs/user-guide.md` is only in the app.

## Phase 4 differences from the design (to report)

- No Figma design for: the Export button, the admin "Deleted (N)" dialog, the import mapping and result dialog.
- List sorted by record number (newest first; unshared records first).
- Location column shows the area only, without the city.
- Requirement column text is built from the record's own fields, so wording differs from the sample text in the design.
- View and Edit both open the form.
- Photo count in the delete dialog was 0 until Phase 6 (now real).
- Party filter uses party colours when a party is chosen.
- Sample data has 30 records, not 152.
- Added `exceljs` (it is in the docs/04 stack).
- Import limits: 20,000 rows and 200 columns. An import can create new pending area options.
- Changed LocalCache (hot row cache, batch writes) and SyncEngine (hold during import, push bursts, shutdown).
- Temporary sample links removed from `/design`.
- The packaged installer was not rebuilt.

## Rules to keep

- Do not invent screens, fields, colours or wording. The design wins over the docs. Report every difference.
- No raw hex colours in components. All user-facing text goes in `src/renderer/strings.ts`.
- Fixed stack. Approved extras only: TanStack Query and Table, `chokidar`, `lucide-react`, `ulid`, `@dnd-kit/core`, `googleapis`, `exceljs`. Ask before adding anything else.
- Secrets go in Electron `safeStorage` or a gitignored `.env`. Never commit, log or send them to the renderer. Do not paste keys in chat.
- Electron security: context isolation on, no node integration, sandbox on, strict CSP with no inline styles, typed preload bridge, Zod check on every IPC call, file paths chosen only through system dialogs in the main process.
- If a requirement is unclear, ask one short question before guessing.

## Phase 5 status

- Built: Form fields tab, Add a field dialog (12 types), Preview form, Dropdown lists tab (reorder, usage, allow-new, review of typed areas, replace before delete), Draft and Publish with the counter, "Show in list" columns. Decisions in docs/07 section G.
- Checks: lint, typecheck clean; 265 unit tests; build ok; 10 of 10 e2e tests pass (admin journey with a real mouse drag, staff forbidden on 17 admin calls).
- Screenshots compared with Figma 11, 12, 13 (`node scripts/screenshot-admin.mjs`, output `.shots/`).

## Phase 10 status

- Built against a fake Google only. Not yet tried with a real Google client id, Sheet or sign-in. Needs `.env` with `YOGYATHA_GOOGLE_CLIENT_ID` (see `.env.example`).
- Built: `GoogleSheetsAdapter` (Sheets and Drive), PKCE sign-in with safeStorage token, wizard (sign in, make or connect a Sheet), no-access and sign-in-again screens, Files and sync screen, conflict dialog, batched creates in the sync engine, Computers and Settings tabs.
- Not built: AI key step in the wizard (Phase 8), Change folders and file counts (Phase 9), Google Drive and OneDrive as database choices.
