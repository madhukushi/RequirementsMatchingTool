# Product review and improvement plan

Reviewed on 2026-12-24. Written for the owner and the delivery team from the app's current code, not only from the design or the build plan.

## Executive summary

The app has moved beyond a prototype. Requirement entry, the records list, import/export, form administration, photos and the Google sync foundation are implemented, and the current unit baseline is healthy: lint and typecheck pass, and 374 unit tests pass.

The next risk is not missing screens. It is **trust in the real shared workflow**: Google Sheets and sign-in are implemented against a fake Google service, but have not yet been proven with a real Google Workspace account and a real Sheet. Workflow, Matches and Ask AI are still placeholders.

The recommended order is:

1. Prove sign-in and real Sheet/Drive sync on two PCs.
2. Complete one full shared-data journey: sign in, create/connect a Sheet, edit the same record, and recover from conflicts.
3. Build Workflow, Matches and Ask AI only after shared data is reliable.
4. Finish release readiness: packaging, signing plan, accessibility, reports, and the remaining administration needs.

## Current status

| Area | Status | PM view |
|---|---|---|
| Project setup and design system | Built | Good foundation; keep the design-system and shell patterns |
| Local data, outbox and conflict handling | Built | Offline editing is useful, but real-Sheet conflict and quota behaviour still need validation |
| Buyer, Seller and Builder forms | Built | Core requirement entry is usable |
| Call notes and drafts | Built | Draft recovery and call logging cover the main sales workflow |
| Requirements list, filters and search | Built | Fast in the service; verify the complete window journey on a normal PC |
| Delete and 30-day restore | Built | Safe for team use |
| Excel import/export | Built | Duplicate handling and import safety are present |
| Photos | Built | Local queue, viewer, captions and reorder are implemented |
| Form settings and dropdown administration | Built | A strong Phase 5 result; staff protection is covered by tests |
| Google sign-in, Sheet and sync foundation | Built against a fake Google service | Not release-ready until real Google accounts and two PCs are tested |
| Files and sync screen | Built partially | Sync and computer status work; Change folders and file counts remain disabled |
| Workflow board | Placeholder | Not started |
| Matches | Placeholder | Not started |
| Ask AI and file search | Placeholder | Not started |
| Windows installer and release signing | Not release-ready | README confirms the installer is not code-signed |
| Accessibility and screen-reader pass | Not complete | No full keyboard/screen-reader release pass is recorded |

## What is already strong

- Requirement and form data can be viewed and changed without losing work during an offline period.
- The list is designed for large data: virtual scrolling and a 20,000-row unit performance baseline are present.
- Import/export has practical safeguards: bad numbers are rejected with reasons, duplicate rows are counted, a running import can stop, and import undo is limited to admins and seven days.
- A daily local backup keeps the last seven copies.
- The form and import no longer silently overwrite every duplicate phone number: the owner chose a warning and an opt-out.
- Every requirement export is recorded in the audit log.
- Follow-up dates, Due today, Overdue, wider text search, copy number and WhatsApp links are implemented.
- Photo handling is present and tested, including drafts, failed uploads, EXIF orientation and a viewer.
- Form settings use drafts and publish, protect locked fields and cover the main staff/admin boundaries.

## Owner decisions already applied

| Decision | Current rule |
|---|---|
| Duplicate mobile numbers | Warn and allow saving; import skips duplicates unless the operator turns this off |
| Excel export | Available to everyone; every export is written to the audit log |
| Follow-up date | Optional `Follow up on` date; Due today and Overdue filters; closed records are not due |
| Build order | Shared data/sign-in should come immediately after Phase 5 |
| Import safety | Stop, large-import confirmation, admin undo for seven days |
| Local backup | Daily copy, keeping the last seven |
| Reports | Not built and still open |
| Named saved views | Not built and still open |
| Saved import mappings | Not built and still open |
| CSV import | Not built and still open |
| More than one admin | Not built and still open |

## Improvements in priority order

### P0: do before team-wide work

#### 1. Validate the real Google connection on two PCs

**Problem:** The fake Google server proves the adapter paths, but it is not proof that Google accepts the real OAuth, Sheets, Drive and quota calls. The real Google setup is the highest delivery risk.

**Action:**
- Supply a real workspace OAuth client id and test account.
- Create one real Sheet and Drive photo folder.
- Use two Windows PCs to test create, edit, offline edit, sync, sign-in again and conflict recovery.
- Measure 20,000-row pull/push time and quota failures.
- Record the exact setup steps that staff must follow.

**Exit criterion:** no placeholder or demo state is used for the team's real data, and two PCs can safely see and restore each other's changes.

**Status:** Google foundation built; real-service validation not complete.

#### 2. Define and report the admin/export control

**Problem:** The owner chose export access for everyone, but an audit line alone does not let the MD review who exported phone numbers or why.

**Action:** keep export open as decided, add an Admin Audit view that can filter exported records and shows the user, time and row count, and keep export of "everything" as the first version.

**Status:** audit entries exist; no admin audit review screen.

#### 3. Finish real-data operational safeguards

**Problem:** The app has offline queueing and daily backup, but a failed real sync or an expired sign-in can still leave the team uncertain about which records reached the Sheet.

**Action:**
- Make the Sync status clearly distinguish "saved locally", "sent", "waiting", "failed" and "conflict".
- Show "N changes waiting" on every relevant screen while offline.
- Add a simple Sync problem view for failed writes, not only for conflicts.
- Test sign-in expiry without losing the outbox.
- Test a stopped import, undo, restore and purge with real data.

**Status:** local sync UI exists; real failure handling needs end-to-end proof.

#### 4. Complete packaging for normal staff installs

**Problem:** A desktop app that staff cannot install or trust will not reach daily use. The README explicitly records the unsigned installer.

**Action:**
- Rebuild and test an NSIS installer on a clean Windows 10/11 machine.
- Fix or document the Electron native package/build baseline.
- Obtain a code-signing certificate and sign release builds.
- Add version number and a short printed/on-screen update and recovery guide.

**Status:** build scripts exist; no release-signed package is recorded.

### P1: makes the daily sales job complete

#### 5. Build Workflow

**Problem:** Stage and Waiting on are useful fields, but there is no board for staff or the MD to see work grouped by stage.

**Action:**
- Build five stage columns, counters, drag to change stage and Waiting on filters.
- Reuse the existing stage rules; moving to Closed must confirm and set `Sale registered`.
- Add Due today and Overdue markers to cards.

**Status:** placeholder only.

#### 6. Build Matches

**Problem:** Staff still search manually even though the matching rules and buyer/seller/builder model are specified.

**Action:**
- Implement the rule engine and match strip before expanding AI.
- Show reasons and wrong-match feedback.
- Cover all buyer, seller and builder reverse-match cases.

**Status:** placeholder only.

#### 7. Build a safe Ask AI / file search

**Problem:** Local file search is not yet available, while the shared Sheet and file privacy rules are already defined.

**Action:**
- Build local file indexing and preview, then the AI answer with source list.
- Strip phone numbers and emails before sending text.
- Clearly show "Only this computer's files were searched."
- Let the admin turn AI off and keep a keyword-only fallback.

**Status:** placeholder only.

#### 8. Add an MD report view

**Problem:** The MD cannot yet answer basic week-over-week questions without opening and filtering the list.

**Action:** add read-only counts for stage, party, area and handler for a chosen week. Use live data and no invented sample totals.

**Owner decision:** still open; keep it outside version 1 unless the first real use demonstrates demand.

#### 9. Remember and save useful list views

**Problem:** Staff who work only one area or stage must repeat filters after leaving the list.

**Action:** keep party, property type, location and stage filters as current personal state, and add named views such as "My buyers" and "Waiting on MD".

**Status:** remembered filters are built; named views are not.

#### 10. Improve import mapping

**Problem:** Repeated imports still require the column mapping to be chosen again, and the preview cannot correct a row.

**Action:** save mappings by file layout, allow fixing a preview row, add CSV import, and state the 20,000-row limit before file selection. Keep the existing rejected-rows file.

**Status:** duplicate preview and rejected rows are built; saved mappings, in-preview fixes and CSV are not.

#### 11. Make team workload visible

**Problem:** Waiting on is stored, but a staff or MD view cannot yet compare it as a queue.

**Action:** add Waiting on as a list column/filter and add its count to the workflow view.

**Status:** field rules exist; list surfacing is partially open.

#### 12. Expand search and aliases

**Problem:** Search covers names, numbers, areas and form text fields, but Tamil and alias quality should be tested with real spellings.

**Action:** verify Tamil aliases from the Areas list and add builder/project/details search results to expected real-data test cases.

**Status:** builder text and form text search are partly implemented; real alias and edge-case coverage should be strengthened.

### P2: polish and trust

#### 13. Add one complete keyboard and screen-reader pass

**Problem:** Components show focus states, but the product has not been through a complete documented accessibility journey.

**Action:** test create, edit, add note, delete/restore, import, admin publish and sign-in with keyboard only and with a screen reader. Aim for the 1366 x 768 layout used by a common Windows laptop.

#### 14. Make record numbers unmistakable

**Problem:** Staff may copy an offline provisional number into a call or message before it becomes final.

**Action:** use a lighter style for `YR-new-*`, add the hint "Number given when saved to the shared database", and prevent provisional-number copying where a final record number is expected.

**Status:** provisional-number rules exist; copy guidance should be checked across the UI.

#### 15. Prepare Tamil display text

**Problem:** Tamil areas already have alias support, but the product's screen text is English-only.

**Action:** keep all text in `strings.ts`, then add Tamil after owner approval of terms and labels. Do not translate a screen ad hoc.

#### 16. Clarify demo and waiting-state language everywhere

**Problem:** Staff must never assume demo records are shared or that a local save reached Google.

**Action:** keep the Demo banner and waiting-change count consistent across the shell, import, export and setup screens.

**Status:** demo banner and waiting-change count are built; verify they remain accurate in every real/Google state.

#### 17. Add more than one admin

**Problem:** One admin creates a single point of failure for restore and settings.

**Owner decision:** still open. Add after real sign-in proves user roles and email identity.

## Product risks

| Risk | Why it matters | Required action |
|---|---|---|
| Google Sheets as the v1 database | Slow writes or quotas can affect 20,000 records | Real two-PC/load test before team adoption |
| Shared phones and files sent to AI | Customer privacy and trust | Strip identifiers, show scope, allow admin disable |
| One admin | Account absence blocks restore/settings | Add multiple-admin support |
| Unsigned Windows installer | Staff may reject or quarantine the app | Plan signing early |
| New areas and spellings | Lists fragment across staff/imports | Review, approve and merge pending areas |
| Placeholder AI, Matches and Workflow | The app appears more complete than it is | Keep placeholders clearly labelled and do not demo as production |
| Scope growth | P1 items can delay a reliable release | Keep core team adoption ahead of reports and saved views |

## Suggested delivery plan

1. **Now:** validate a real Google Sheet, sign-in and Drive folder on two PCs.
2. **Next:** fix real sync, conflict and sign-in recovery failures found by those tests.
3. **Then:** build Workflow, Matches and Ask AI in that order.
4. **Parallel only where safe:** installer/signing, accessibility, and one complete E2E release pass.
5. **After real use:** choose MD reports, saved views, CSV/import fixes and a second admin based on measured demand.
