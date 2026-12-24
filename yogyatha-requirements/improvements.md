# Product review and suggested improvements

Reviewed on 2026-12-24, at the end of Phase 4. Written from a product manager's point of view, for the owner of the app.

These are suggestions. None of them is built. Several go beyond the docs and the Figma design, so each one needs your decision before it is built (the rule is: do not invent screens, fields or wording).

## Status after the owner's review (2026-12-24)

Your answers: duplicates warn but allow saving; export stays open to everyone; add the follow-up date; move the shared database earlier.

| # | Improvement | Status |
|---|---|---|
| 1 | Shared database and sign-in earlier | Build plan changed (Phase 10 after Phase 5). Not built yet |
| 2 | Duplicate mobile numbers | Done: warning on the form, count and skip in the import |
| 3 | Import Cancel, Undo, large-file confirmation, daily backup | Done |
| 4 | Export permission | Left open to everyone, as you chose. Each export is in the audit log |
| 5 | Follow-up date | Done: header date, Due today and Overdue filters, red overdue mark |
| 6 | "Today" view | Done as the "My follow-ups" chips above the list |
| 7 | Copy number and WhatsApp | Done, on each list row |
| 8 | Remember filters | Done for party, property type, location and stage. Named saved views not built |
| 9 | Wider search | Done: builder and the text fields of the form |
| 10 | Better import | Partly: duplicate check added. Saved mappings, CSV and fixing rows in the preview not built |
| 11 | Demo banner, waiting changes when offline | Done |
| 12 to 16 | Record number style, Waiting on column, MD reports, keyboard and screen-reader pass, Tamil screens | Not built |

## 1. Where the product stands

| Area | State |
|---|---|
| Requirement form (Buyer, Seller, Builder), call notes, drafts | Built (Phase 3) |
| Requirements list, search, filters, delete, admin restore | Built (Phase 4) |
| Excel import and export | Built (Phase 4) |
| Workflow board, Matches, Ask AI, Files and sync, Admin form settings | Empty placeholder screens |
| Photos | Not built (count shows 0) |
| Shared database | Demo only. Data lives in a fake shared store on one PC. Staff cannot share records yet |
| Sign-in and roles | Demo user switch only. Real Google sign-in is Phase 10 |

**What this means in plain words:** one person can try the app on one computer. The team cannot use it yet, because the shared database and sign-in arrive in Phase 10, which is late. The goal "one place for all requirements" is only reached at that point.

## 2. What is good

- The list stays quick with 20,000 records. Search is under 25 ms in the service, and about 0.6 s in the window.
- Nothing is lost silently. Edits queue offline, conflicts are shown instead of overwritten, and a draft survives a restart.
- Delete is safe: a clear dialog, 30 days to restore, and every change is written to an audit log.
- Import checks every row, rejects bad phone numbers with the reason, and lets you save the rejected rows to fix and re-import.
- Text is in one file, so wording and a future Tamil version are easy to change.

## 3. Improvements, in order of importance

### P0: fix before the team relies on it

**1. Move the shared database and sign-in earlier (Phase 10 to right after Phase 5).**
- Problem: until then, nobody can use the app for real work, and everything we test is against a fake store. Real Google Sheets problems (slow writes, quotas, offline gaps) are found last, when they are most expensive to fix.
- Suggestion: build the Sheets adapter and Google sign-in before Workflow, Matches and Ask AI. Those three screens only have value once real data is flowing.
- Risk if ignored: a late discovery that the Sheet is too slow for 20,000 records. Docs 07 already says "best-effort conflict detection"; test it with two real PCs early.

**2. Duplicate detection.**
- Problem: I found no check for the same mobile number being entered twice, on the form or in an import. In a business where one customer calls from many sources, the same person will end up with several records, and two staff will call them about the same need.
- Suggestion: when a contact number matches an existing record, show a gentle warning on the form ("Karthik Raman already has YR-0148. Open it?") and, in the import preview, a count of rows that match existing records, with a choice to skip them. Do not block saving; a family may share one number.
- Needs from you: should a match block, warn, or only be listed?

**3. Backups and a way back from a bad import.**
- Problem: an import of 20,000 rows cannot be undone, and I found no backup of the local data on the PC. A wrong column mapping would put thousands of wrong records into the shared database.
- Suggestion: (a) after the preview, require typing or ticking a confirmation when the import is large; (b) tag every imported record with its import (the audit line already names the file) and offer "Undo this import" to the admin for 7 days, using the existing soft delete; (c) make a daily copy of the local database file, keeping the last 7.
- Also: there is no Cancel while an import runs (about 30 s for 20,000 rows). Add a Cancel button that stops after the current batch.

**4. Who may export phone numbers.**
- Problem: the Export to Excel button works for every staff member, and I found no role check on it. The file contains customer names and mobile numbers, and it leaves the app where nothing controls it. Staff turnover is a real risk for a sales team.
- Suggestion: let the admin decide whether staff may export (a setting), and show the admin who exported and how many rows (an "export" line is already written to the audit log, but there is no screen for the admin to read it yet). Consider limiting staff to exporting only their own records ("Handled by me").
- Needs from you: should staff be allowed to export everything?

### P1: makes the daily job much easier

**5. A "next follow-up" date on every requirement.**
- Problem: the app tracks "waiting on" (team, customer, MD) but has no date for when to act. A sales team lives on "call back on Thursday". Today a requirement can sit in "Waiting on customer" for weeks and nobody is told.
- Suggestion: one optional Follow-up date field in the header beside Stage and Handled by. Add a list filter "Due today / Overdue" and show overdue ones in red on the list and on the workflow board. This also gives the board a reason to exist.
- Note: this is a new field that is not in Figma or the docs, so it needs your approval and a design.

**6. A "Today" start view.**
- Problem: the app opens on the full list of every requirement. Each person's real question is "who do I call today?".
- Suggestion: a saved filter, or a small strip above the list: "My follow-ups: 5 due, 2 overdue". Reuse the list; no new screen is needed.

**7. Calling and sharing in one click.**
- Problem: the list shows the mobile number as text. Staff will copy it into the phone or WhatsApp by hand, hundreds of times a week.
- Suggestion: a "Copy number" action and an "Open in WhatsApp" link (wa.me, opens the browser). This stays within the non-goals (no automatic WhatsApp import). A "Log a call" shortcut on the list row that opens the call-note box would also save many clicks.

**8. Let staff save and reuse filters; remember the last one.**
- Problem: filters reset when you leave the list, so someone who works one area (for example Velachery buyers) has to set it every time.
- Suggestion: keep the last filters per user, and add named views ("My buyers", "Waiting on MD").

**9. Search should find more than name, number, area and contact.**
- Problem: search looks only in those four things. A person typing "3 BHK" or "near school" or a builder name finds nothing.
- Suggestion: also search the property type, builder, project and details text. The admin form setting "AI can search this field" already exists in the docs; reuse it for list search.

**10. Better import mapping and checking.**
- Suggestion: remember the column mapping for the same file layout; show a sample of rejected rows right in the preview (the first five are already listed); allow fixing a row in the preview instead of re-saving and re-importing the whole file; accept CSV as well as xlsx (many exports from other tools are CSV).
- Today a file over 20,000 rows is refused. Say how to split it, and tell the user the limit before they choose the file.

### P2: polish and trust

**11. Show where the data stands in plain words.**
- The header says "Syncing..." and the subtitle says "N records in the shared database", but in demo mode that is not true. Show a clear "Demo mode: records are not shared" banner until the real database is connected, so nobody enters real customers into the demo store.
- When offline, show how many changes are waiting to send ("3 changes will send when you are online").

**12. Make record numbers less confusing.**
- Offline, a new record shows `YR-new-39FB`. That is per the decisions, but staff will quote it to customers. Show it in a lighter style with the hint "Number given when saved to the shared database", and prevent copying it into the call notes as if final.

**13. Stage and "Waiting on" should drive the list.**
- Add "Waiting on" as a list column or filter. The decisions file already defines the defaults; surfacing them on the list lets the MD see in one view what is stuck with the team.

**14. Reports for the MD.**
- Nothing yet answers "how many new buyers this week, how many closed, which area is busiest, who handles the most". The data and the audit log are already there. A simple read-only summary (counts by stage, party, area and handler, for a chosen week) would be valuable and is low risk. Needs your decision on whether it belongs in version 1.

**15. Accessibility and keyboard.**
- The docs require everything to work from the keyboard. Rows are selectable with Enter, but I have not tested the whole flow with the keyboard only, or with a screen reader, or on a small laptop screen (1366 x 768 is common). Add one test pass for each before release.

**16. Language.**
- Customers and areas have Tamil names. The area suggestions on the form already match Tamil aliases (docs 07); the list search box does not use them yet, so a Tamil spelling of an area may find nothing. Consider whether the screen text should also be offered in Tamil later; because all text is in one file, this is cheap to prepare for now and expensive to retrofit.

## 4. Product risks to keep in view

| Risk | Why it matters | Suggested action |
|---|---|---|
| Google Sheet as the database | Slow with 20,000 rows, limited write rate, no real transactions | Test with the real Sheet and two PCs early (item 1). Keep the adapter clean so a database can replace it |
| Shared files and phone numbers sent to an AI provider | Privacy and trust | The decisions already strip numbers and emails; show staff what is sent, and let the admin turn Ask AI off |
| SmartScreen warning on install | Staff may refuse to install | Plan the signing certificate now; it can take weeks to get |
| One admin (the MD) | If they are away, nobody can restore or approve new areas | Allow more than one admin |
| Many pending areas typed by staff | Lists fill with spellings of the same place (imports create these too) | Show "N new areas to review" on the admin screen, with a merge option that points one spelling at another |
| Scope growth | Items 5 to 14 are new features | Keep version 1 to the docs; pick at most two from P1 |

## 5. Suggested next steps

1. Approve or change Phase 4 (see the report).
2. Decide the four questions above: duplicates (item 2), staff export (item 4), follow-up date (item 5), and moving the shared database earlier (item 1).
3. Before Phase 5, add the small safety items that cost little: import Cancel and "Undo this import" (item 3), and the demo-mode banner (item 11).
4. Put the shared database and sign-in right after Phase 5, then continue with Workflow, Matches and Ask AI on real data.
