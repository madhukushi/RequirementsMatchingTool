# 07 Decisions (answers to Copilot's questions)

This file overrides `docs/01` to `docs/06` and `.github/copilot-instructions.md` wherever they disagree. Update the other files to match as you go.

## A. Answers to the five questions

1. **Database.** The Google Sheet is the v1 store, behind `StorageAdapter`. Use best-effort conflict detection (re-read just before writing, compare `version`). Do not build a real database now. Keep the adapter clean so a database can replace the Sheet later.
2. **Sign-in.** Google sign-in for each person, OAuth with PKCE in the system browser. Roles come from the `Users` tab by email. The app is published as Internal in the company's Google Workspace if the company has one. If not, use Testing mode with a test-user list, and show a friendly "sign in again" screen when the token expires. The owner creates the Google Cloud project.
   - **First admin:** the person who creates the shared Sheet in the first-run wizard becomes the first admin. The wizard writes their email into `Users`. Everyone else is added later by an admin.
3. **AI (replaced on 2026-12-28, see section N: a free model on each PC, no key).** Claude through `AiProvider`. The admin pastes the API key once per PC on the first-run screen. It is stored with `safeStorage`, never in the Sheet or in git. Sending short file snippets to the provider is allowed. Strip phone numbers and emails first. Who pays: the owner, one account for the whole team. A central key service is a later improvement.
4. **File search.** Version 1 searches only the files on the same PC, plus the shared Sheet data. Do not upload index files to Drive yet. Keep `SearchScope` in the code so the shared index can be added later (this changes Phase 9 and `docs/05` section 3). Ask AI must say "Only this computer's files were searched."
5. **Name and Waiting on.** Add a locked first field **Name** to every form.
   - Buyer: customer name. Seller: owner name. Builder: the builder's name, using `autoMatch` on the Builders list.
   - Store it in the `name` column. For a builder record, leave `builderText` empty.
   - **Waiting on** is a choice beside Stage and Handled by in the header. Staff can change it. When Stage changes it is set automatically (see section C), and staff can override.

## B. Contradictions fixed

- **Photos:** the `Photos` table is the only source of truth. The `photos` field is `storeIn: "none"`. Never copy photo ids into `data`.
- **Libraries approved** (in addition to the stack in `docs/04`): TanStack Query, TanStack Table, `chokidar`, `lucide-react`, `ulid`, `@dnd-kit/core`, `googleapis` (or `google-auth-library` with plain fetch). Add nothing else without asking. Update `copilot-instructions.md` to match.
- **Record numbers:** while offline, show a provisional number like `YR-new-7F3A`. The real `YR-0148` is assigned when the record syncs. Never show a provisional number as final.

## C. Rules for the gaps

- **Waiting on defaults:** Stage New or Called back sets `team`; Details sent or Site visit sets `customer`; Price or Offer sets `md`; Closed sets `none`.
- **Protected stages:** the first and last stage cannot be renamed, deleted or reordered. Admin can edit the stages between them.
- **Counts:** every counter (workflow, lists, usage counts) is computed from data. Ignore the sample numbers in Figma.
- **Distance matching:** no geocoding. Use area names first. If both the requirement and the property have coordinates (from GPS URLs), compute straight-line distance with the haversine formula. Otherwise ignore the distance need and show "distance not checked". Do not show "1.1 km from station" unless it was computed.
- **Seller and builder matching:** the reverse of buyer matching. For a seller or builder record, run the same needs rules with the seller's property as the "property" and each open buyer requirement as the "requirement". Show "N buyers fit".
- **Tamil and English names:** add an `aliases` column (list of strings) to `ListOptions`. Match typed text against label and aliases after normalising (lowercase, remove spaces and dots). Seed the Areas list with Tamil aliases, for example வேளச்சேரி for Velachery.
- **Purge:** after 30 days a soft-deleted record is permanently removed along with its call notes and Drive photos. Run this check when an admin opens the app, and show "N records purged". Write each purge in the `AuditLog`.
- **Wrong match flag:** add a small "Wrong match" button on each match. Store it in the `Matches` cache and exclude it from the next run.
- **Draft badge:** a record with an unsaved local draft shows "Draft on this PC". If the shared record changed since the draft began, warn before Save changes.

## D. Screens with no Figma design

Build these from the existing components and tokens, in the same style. Mark each in your report as "no Figma design". Do not invent new colours or components.

- Recycle and restore view (admin)
- Excel import: column mapping and preview
- Conflict dialog (layout described in `docs/04`)
- Plan site visit and Move to Closed confirmations
- Sign-in and first-run wizard (sign in, create or pick Sheet, create Drive folder, paste AI key, choose folders)
- AI key setup (inside Files and sync)
- First-time folder consent message (text in `docs/05` section 6)

## E. Engineering notes

- **Phase 0 must prove packaging:** `better-sqlite3` rebuilt for Electron, and an NSIS installer that starts on a clean Windows machine. Do this before building features.
- **Installer signing:** plan for a code-signing certificate. Until then tell staff to expect the Windows SmartScreen warning.
- **Sheets quotas:** pull only rows changed since the last sync, batch writes, never poll more than once per 30 seconds, read screens from SQLite.
- **Index privacy:** strip phone numbers and emails before indexing text for AI, even on the same PC.
- Start with Phase 0 in a new `yogyatha-requirements/` folder.

## F. Decisions after the Phase 4 review (2026-12-24)

Answers from the owner to the product review in `improvements.md`.

- **Duplicate mobile numbers:** warn, never block. The form shows "X already has YR-0148 with this number" with a link to open that record. An import counts rows whose number is already on a record or earlier in the same file and leaves them out unless the person turns that off. Left-out rows are in the "rows not imported" file with the reason.
- **Export to Excel:** stays open to everyone, with everything. Each export is written to the audit log.
- **Follow-up date:** every requirement has an optional "Follow up on" date in the header. The list has Due today and Overdue choices for the signed-in person's records. Closed records (waiting on "none") are never due. No Figma design.
- **Build order:** Phase 10 (Google Sheets and sign-in) comes right after Phase 5. See `docs/06`.
- **Import safety:** a running import can be stopped; the rows already added stay. An admin can undo a whole import for 7 days. The records go to the 30-day deleted list, so they can still be restored. From 1,000 rows, the person confirms the column choices first.
- **Backups:** one copy of the local database a day in `backups/`, the last seven kept.
- **Not built, still open:** reports for the MD, named saved views, saved column mappings for imports, CSV import, and more than one admin.

## G. Phase 5 decisions (2026-12-24)

- **Lists are live, forms are draft and publish.** Editing a dropdown list applies at once and is audited. Only form fields go through Draft and Publish. The "N changes not published" counter counts form changes across all three forms, and one Publish publishes all of them.
- **"Use the same field in":** label, hint, rules, "Show in list" and "AI can search" are shared with other forms that have the same key, only where that form's value still equals the old one (so the Builder form's own "Builder" label stays). Required and Shown are per form. The chips add or remove a copy of the field in another form's draft.
- **Keys:** a new field's key is camelCase from its label, made unique against record columns, every form key (published and draft) and every key already saved in record data. A key is never reused, so hiding or removing a field never loses data.
- **Server rules:** labels are unique within a form. Dropdown, Auto-match and chips fields need an existing list. One photos field per form. A published field cannot change its list, input type or storage. Locked fields (This is for, Name, Location, Contact) cannot be hidden, removed or made optional.
- **New list:** the Add a field dialog defaults to a new list named after the label. Built-in lists (stages, call with) cannot be chosen.
- **Stages:** the first and last stage cannot be renamed, deleted or moved. A new stage goes before the last one and waits on the team.
- **Options:** the stored value never changes on rename. Renaming an area or builder also updates the text on records that use it. Deleting a used option needs a replacement, and records move in one step.
- **Pending areas:** Approve adds the typed place to the list and links the records. Merge adds it as an alias of an existing place and fixes the records.
- **Check for 10 digits:** sets `rules.digits = 10`. A mobile field without it is not length-checked. Contact and Alternate contact are stored in columns, so the check is always on for them.
- **Show in the records list:** adds a column on the Requirements page, for fields stored in data on a published form. No Figma design for that column.
- **AI can search this field:** stored as a flag only. Phases 8 and 9 use it.
- **No Discard button:** the design has none. `FormsService.discardAll` exists and is tested.

## H. Phase 10 decisions (2026-12-24)

- **Google access:** the app asks for Sheets and full Drive access, not "Drive file only". The "file only" access is per app copy, so a second computer could not open the Sheet or photo folder the first one made. This needs the app to be published as Internal in the company's Google Workspace (decision 2), or Testing mode with a test-user list.
- **Client id:** the Google client id (and the desktop "secret", which Google says is not secret) come from `.env` at build time (`YOGYATHA_GOOGLE_CLIENT_ID`, `YOGYATHA_GOOGLE_CLIENT_SECRET`). `.env` is never committed. Without it the app shows "Google sign-in is not set up".
- **First run (no Figma design):** sign in, then either make a new Sheet (the person becomes the first admin, with the lists, forms and an empty Users list written for them) or paste the link to a Sheet that the admin has shared. A person whose email is not an active row on the Users tab sees "You do not have access yet". Sharing the Sheet and Drive folder in Google is still done by the admin, in Google.
- **Sample data:** a demo copy opens on sample data until an admin chooses "Connect to Google" on Files and sync. A release build has no sample data and always starts at the wizard. Each Sheet has its own local database file, so Sheets never mix.
- **Offline:** a computer that has opened the app once opens again with no internet from its local copy. The very first sign-in needs the internet once, to read the Users tab.
- **Sign in again:** when Google stops accepting the saved sign-in, a full-screen "Sign in again" replaces the app. Changes made meanwhile stay in the outbox and are sent after signing in.
- **Conflicts:** a conflict opens from "Sync problem, tap for details". It shows only the fields that differ, one record at a time, with Keep mine, Use theirs and Choose field by field. The last decision closes the dialog. No Figma design.
- **Files and sync:** Google Drive and OneDrive are supported storage providers. Admins can connect a Google Drive folder or a shared OneDrive `.xlsx` workbook; a blank link reuses the saved connection or creates a fresh store. Stores stay separate and are not migrated when switching providers. A new shared store is initialized only if its location is empty. "Change folders" remains disabled until file search (Phase 9). "Add a computer" provides the active provider's share link and join instructions. The renderer never opens links itself.
- **OneDrive setup:** register a Mobile and desktop app in Microsoft Entra with the redirect address `http://localhost/callback`, then configure `YOGYATHA_MICROSOFT_CLIENT_ID` at build time and optionally set `YOGYATHA_MICROSOFT_TENANT` (defaults to `common`). Sign-in uses Microsoft delegated Graph access; refresh credentials are encrypted by `safeStorage`. Workbooks use worksheets for record tables and files. The admin shares a newly created workbook in OneDrive and pastes its sharing link on other computers; the app does not create broader permissions automatically. Real Microsoft sign-in and cross-computer operation must be validated with the production app registration.
- **Testing without Google:** the tests use a built-in fake Google (`tests/unit/helpers/fakeGoogle.ts`). It is not proof that real Google accepts the same calls. Before relying on it, try one real sign-in and Sheet with the real client id.

## I. Phase 6 decisions (2026-12-24)

- **File types:** JPG and PNG only, checked by the first bytes of the file, not its name. WebP and iPhone HEIC pictures are refused with a message ("Only JPG and PNG pictures can be added."). 10 MB each, 10 per record.
- **Where files are read:** "Add photos" opens the system picker in the main process. Dropped pictures are sent as bytes, never as a path. Nothing in the renderer names a path.
- **Caption:** starts as the file name without the extension, and is edited from the pencil icon on the thumbnail (Edit photo: caption, Replace photo). 60 characters at most.
- **Replace:** makes a new photo in the old one's place with the same caption and position, and deletes the old one. Every computer then sees a delete and an add, not a half-done edit.
- **Delete:** asks first ("Delete this photo?"), because the files are removed from the shared folder.
- **Reorder:** drag a thumbnail in the viewer, or Alt with the left or right arrow. The order is saved in each photo's `position`.
- **Upload queue:** a photo is shown at once from this PC and uploads in the background. The form shows "Waiting to upload" (also while offline). If the shared folder refuses the picture, it shows "Upload failed. It will be tried again." with a Retry link, and the photo stays queued. The failed state is kept in memory, so after a restart it shows "Waiting to upload" until the next try.
- **New requirement:** pictures added before the first Save changes are kept on this PC and listed in the draft (`pendingPhotos`). They become photos when the record is saved, like pending call notes. Discarding the draft removes the files. View photos works for these too (the design says it is disabled on a new form).
- **Clean-up:** pictures on this PC that belong to no photo and no draft are removed once they are two days old.
- **Demo mode:** the demo "shared folder" is in memory and is not saved between runs, so a picture that was added on another computer is only available on this PC. Pictures added on this PC are always kept in the local photo folder.
- **Not built:** WebP and HEIC, photos on the Seller and Builder "File" field (Phase 9 and later), and showing a photo count in the list.

### J. Small improvements from improvements.md (2026-12-24)

- A record that is not in the shared database yet shows "New" in the list, in italics, with the hint "Number given when saved to the shared database". The record screen subtitle says the same instead of showing YR-new-…. No Figma design for either; the wording comes from improvements.md item 14.
- The list has Waiting on choices (Our team, Customer, The MD) beside the follow-up choices, built from the existing Chip. They are not remembered between visits. A column was not added, because the table widths follow screen 2.
- The Sync problem dialog also says how many changes are waiting to be sent.

### K. Phase 7 decisions (Workflow board, 2026-12-28)

- **Columns:** one for each active stage, in the order set in Form settings (the five defaults). A stage an admin has retired still shows, after the others, while a visible record is in it.
- **Counters:** Waiting on our team, the customer and the MD are counted from the same records the board shows (after the time range and team member), so they always add up to the cards that are waiting. Closed sales are not counted. Sample numbers in Figma are ignored.
- **Time range (no Figma options beyond "Updated this week"):** Updated today (since midnight), Updated this week (the last 7 days), Updated this month (the last 30 days) and Updated any time. The board opens on "this week", as in the design. This is by the time a record was last updated.
- **Team member:** Whole team, or one active person. It filters on "Handled by".
- **Card:** party tag, name, the kind of property and the area (for example "Villa, Injambakkam"), who it is waiting on, and who handles it. "Waiting on the MD" is red, the other waiting states are plum, and a closed sale shows a green tick and "Sale registered". A record waiting on nobody in a stage that is not Closed shows no waiting line. The green is the existing builder green token.
- **Moving:** drag a card to a column, or press Alt with the left or right arrow on the focused card. Waiting on follows the stage as it does in the form (docs/07 section C). Nothing else on the record changes. The move is saved on this PC and queued for the shared database, and it is recorded in the audit log. If someone else moved the same card, the sync raises the usual conflict.
- **Closed:** moving to a stage whose value or label says "closed" asks first ("Move <name> to Closed?"), then sets Waiting on to nobody, which the board shows as "Sale registered". There is no separate "sale registered" field. Moving a card out of Closed asks nothing.
- **Clicking a card** opens the requirement. A drag does not.
- **Large boards:** a column draws at most 100 cards and says how many there are. Choose a shorter time range to see fewer.
- **Wording without a Figma design:** the time range choices, the empty board ("Nothing here yet"), the Closed confirmation, the move announcement for screen readers and the error lines.
- **Not built:** the board does not use the Waiting on filter from the list, and it does not remember the time range or team member between visits.

### L. Phase 8 decisions (Matches, 2026-12-28)

- **Where properties come from now:** a local `properties` table on each PC (`LocalCache`). In demo mode and in tests it holds the 12 sample rows (`buildSampleProperties`, in `src/shared/sampleData.ts`). The Phase 9 indexer will replace the rows with ones read from spreadsheets and brochures. A release build has no sample rows, so Matches says "No property files to check yet" until then. No Excel import of properties was added.
- **Matches cache is local:** the saved matches, the checked time and the Wrong match flags live in this PC's database only. They are not sent to the Google Sheet, so a Wrong match mark on one PC does not hide the match on another. Safe to delete and rebuild.
- **Needs come from fixed words, not AI:** the Details text is read with fixed word lists (`readDetails`). A lift, car park, covered car park, power backup, security, gym, swimming pool, play area, clubhouse or gated community is a must-have. East, west, north or south facing, higher floor and ground floor are preferences. "Prefers", "ideally" and similar words turn what follows in that sentence into preferences. "Must" and "needs" turn it into must-haves. "Within 2 km" sets the distance (3 km when not written). "Before April", "by June", "in March", "within 3 months" and "immediately" set the move-in date (a month that has passed this year means next year). "Higher floor" means the 5th floor or above.
- **Which needs are checked:** only the ones the requirement states, from: size, budget, area, must have, prefers, move in. The property type must be equal, otherwise the property is not listed (it is not a near miss). Each need is a tick (met), an amber triangle (near), a red cross (missed) or a grey dash (the file does not say). Near means one size off (one BHK or one ground), or up to 5% over the top of the budget. A price below the budget is a miss, as in docs/05.
- **Area and distance:** the same area (compared through the Areas list and its aliases) is met. Otherwise, only when the requirement has a GPS URL and the property has coordinates, the straight-line distance is worked out and checked against the limit. With no coordinates the area is a miss and the text says "Distance not checked". The design's "1.1 km from station" is not shown, because the station is never located.
- **Which properties are listed:** more than half of the needs the file can answer are met (4 of 6, 2 of 3), and at least two needs are met when there are two or more. A need the file does not list is not counted against the property. At most 30 matches are kept, best first: most needs met, then most near matches, then price closest to the middle of the budget.
- **Seller and builder records:** the record is read as a property (type, size, price, area, GPS, sq ft, and amenities and facing found in Details) and every open buyer (not closed) is checked against it with the same rules. The cards show the buyer. This has no Figma design. A seller or builder record with little detail lists fewer buyers, because a need the record does not mention is "not listed".
- **Cached results go stale** when the record changes, the property rows change, or (for sellers and builders) the set of open buyers changes. Check again always runs the rules now.
- **Wrong match:** hides the match and keeps it out of later runs. A "Show again" button under the list brings all hidden matches back. After hiding one, an "Undo" button shows for that match.
- **Plan site visit:** asks first. It adds a call note ("Site visit planned for <property>.") and moves the buyer to the Site visit stage, but never back from a later stage. From a seller or builder record the buyer in the card is the one planned for.
- **Open file:** the screen names the property, and the main process reads the path from the saved row. A file on another computer says "This file is on <computer>, not on this computer." and does not open. The "copy path" button in docs/05 section 3 is not built (version 1 searches one PC).
- **Wording and layout without Figma:** the page opened from the menu (a search list to choose a requirement), the Wrong match, Undo and Show again buttons, the Plan site visit confirmation, the empty states, the error lines and the seller or builder cards. The needs panel says "What they need" (the design says "he", and the app does not guess pronouns). The footer says matches come from the property files on this computer, because no AI reads them yet.
- **Not built:** property pictures on the cards (a grey tile stands in), the AI step that reads brochures without rows, full-text search of chunks for must-haves, and the real "Matches" cache in the shared Sheet.

### M. Phase 9a decisions (File indexer, 2026-12-28)

- **One computer only (decision 4):** the search index is a separate file on this PC (`index.db`, or one per shared Sheet). It is never uploaded. The consent message says "on this computer only" instead of the sharing text in docs/05 section 6.
- **Libraries:** `pdfjs-dist`, `mammoth`, `jszip` and `chokidar`, approved by the owner.
- **Where it runs:** in the main process, one file at a time with a pause between files, not in a worker thread as docs/05 says. A very large file can hold up the app while it is read.
- **Who chooses folders:** an admin, for the computer they are using. "Change folders" shows only on that row. The folder comes from the Windows folder dialog.
- **What other computers see:** the last two parts of each folder, the file types and the count, as in the design. The full path stays on this PC.
- **Contacts:** phone numbers and email addresses are removed before text is saved to the index.
- **Search:** text with every word first, then text with some of them. Small words such as "near" are ignored. File names are searched.
- **Properties:** once a folder is chosen, rows found in spreadsheets replace the sample rows used by Matches. A price below 1,00,000 with no lakh or crore in its heading is left empty, not guessed.
- **A folder that cannot be opened** (an unplugged drive) keeps what was read from it. Removing a folder removes its files from the index at once.
- **Not read:** scanned PDFs with no text, damaged or locked files, and files over 50 MB. The folder window counts them.
- **No Figma design:** the folder window and its consent message.

### N. Phase 9b decisions (Ask AI, 2026-12-28)

- **Free AI on each PC, not Claude (owner's choice, replaces decision 3):** the AI is `qwen3.5:2b-q4_K_M` run by Ollama, a free program installed on each computer. There is no key, no cost and no internet use after the 1.9 GB download. It sits behind `AiProvider`, so Claude can be added later. No new library: the app talks to Ollama with plain web requests, and only ever to this computer (127.0.0.1).
- **Set-up:** an "AI on this computer" card on Files and sync shows if it is ready. An admin gets two buttons: Get Ollama (opens its download page) and Download the AI model. The AI key step of the wizard is no longer needed.
- **The table never comes from the AI (changes docs/05 section 4):** the question is read with fixed words (type, BHK, grounds, price, area, facing, features, ready), and the rows come from the property rows and the sellers' and builders' records. The AI only writes the sentence above the table. A small model would get prices wrong.
- **Answers are checked:** the AI can only name sources it was given, and any price, size or other number that is not in them hides the answer. It gets one more try first. A wrong statement without a number is not caught.
- **Speed:** the rows show at once and the sentence follows, because an office PC can need a minute or more. Limits are 8 snippets and 4,000 characters (docs/05 suggests 20 and 12,000), and 3 minutes for the AI.
- **"Near" an area** means in that area by name, because there is no geocoding.
- **No AI needed:** "Who has not been called" is counted from the call notes (7 days; 30 for "this month"). Closed records are left out.
- **Keyword results** show when Ollama is missing, stopped, too slow, or its answer is hidden. Turning the internet off does not stop the AI, because it runs on the PC.
- **Match with buyers** lists the open buyers that fit the properties from files in the answer, with the Phase 8 rules.
- **Follow-up questions** are not suggested by the AI, and each question stands alone.
- **Source places:** spreadsheet rows read together now say "rows 2 to 8" and not only the first row. The index is rebuilt once by itself.
- **Wording that differs from Figma:** the subtitle and the grey box say "this computer", and the warning adds "Only this computer's files were searched."
- **No Figma design:** the AI card, the first page before a question, the working, empty and error lines, and the keyword notices.

### O. Phase 11 decisions (release, 2026-12-28 and 29)

- **Brochure file (owner):** built in this phase. There is no Remove button, because the design has none.
- **Two installers (owner):** practice (sample data) and real. The real one refuses to build without the Google client id and secret. The practice app has its own name, id and data folder. The real one also refuses if sample data is found in it, and it leaves out the `/design` page.
- **App icon:** made from the owner's logo, on a white rounded square.
- **Version:** 1.1.0 (1.0.0 was the first real installer, before Google Drive and OneDrive storage). The installers are not code-signed, so Windows SmartScreen warns once.
- **Keys:** Ctrl+S runs Save. Enter does not submit the long requirement form (the kit says Enter submits), so a stray Enter cannot share a half-filled record. Enter still works in search, Ask AI and dialogs.
- **Accessibility:** checked by our own test (`tests/e2e/a11y.ts`), because no new library was approved.
- **Speed:** `tests/unit/scale.test.ts` runs 20,000 requirements with 100,000 chunks.
