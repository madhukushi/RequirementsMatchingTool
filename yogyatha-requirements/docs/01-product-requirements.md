# 01 Product requirements

## 1. Summary

Yogyatha is a Chennai real estate business. It deals with **buyers**, **sellers** and **builders** of land, apartments and villas. Staff currently keep requirements in many Excel sheets, PowerPoint files, Word files, PDFs and Markdown notes. This app puts them in one place.

The app is a **Windows desktop application** with a **shared database** that every installed copy uses. Supported stores are Google Sheets, Google Drive and OneDrive.

## 2. Users

| Role  | Who                    | Can do                                                                                                                                                      |
| ----- | ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Staff | Sales and calling team | Create, view, edit and delete requirements. Add call notes and photos. Use workflow, matches and Ask AI.                                                    |
| Admin | The managing director  | Everything staff can do. Also manage form fields and dropdown lists, restore deleted records, choose the shared database, choose which folders AI may read. |

## 3. Goals

1. One clear screen to create, view, edit and delete requirements.
2. Track who must act next on every requirement (our team, the customer or the MD).
3. Match each requirement with properties found in the company's own files.
4. An AI helper that answers questions from the shared database and from files on every computer that has the app.
5. Forms that the admin can change without a developer.

## 4. Non-goals for version 1

- No mobile app. No web version.
- No payments, agreements or e-signatures.
- No automatic WhatsApp import. (Planned later; keep the data model ready for it.)
- The AI does not edit files and does not contact customers.

## 5. Core features

### 5.1 Requirement forms (Buyer, Seller, Builder)

Each requirement belongs to one party type. The top of the form has a three-way switch: **Buyer / Seller / Builder**. Each type has its own form. The admin controls which fields each form has.

**Common behaviour**

- **Location**: as the user types, suggest matching saved areas with the number of records in each ("23 records here"). The last suggestion is always "Keep "<typed text>" as typed", which saves the text as a new place. New places go to a review list for the admin.
- **GPS URL**: accepts a map link or coordinates. A button "Open map" opens it in the default browser.
- **Builder** (Buyer and Builder forms): suggest registered builders as the user types ("4 projects"). If the name is not registered, keep it as typed and show "New name, kept as typed".
- **Contact** and **Alternate contact**: two separate boxes, one mobile number each. Check for exactly 10 digits. Show the error "This number has only N digits. A mobile number needs 10." Alternate contact is optional.
- **Photos**: show up to two thumbnails with a caption. Buttons: Add photos, View photos. Each thumbnail has Edit (replace or rename) and Delete. View photos opens a viewer with a large photo, thumbnails, Delete, Replace and Add photos. Allow drag and drop. Up to 10 photos per record.
- **Call notes**: right column on the form. A box to add a note with a "Call with" choice (Buyer, Seller or Builder), an Add note button, then a list of notes (newest first) with party tag, date and time, author, and edit and delete icons.
- **Header**: name, party tag, record number (YR-0148), Stage and Handled by choices.
- **Buttons at the bottom**: Delete (left), then Save and Save changes (right).

**Fields by form (defaults; the admin can change them)**

Buyer: This is for, Location, GPS URL, Builder, Contact, Alternate contact, Requirement (property type, size, budget), Details, Photos.

Seller: This is for, Location, GPS URL, Property (type, size, asking price), Area (land area, built-up area), Documents (Title deed, Patta, EC, Approved plan, shown as chips), Contact, Alternate contact, Details, Photos.

Builder: This is for, Builder, Project, Location, GPS URL, Available (type, size, units left), Price range, Open to (Selling flats, Bulk booking, Joint venture), Brochure (file), Contact, Alternate contact, Photos.

### 5.2 Requirements list

A table of all records with filters: party (All, Buyers, Sellers, Builders), property type, location, stage, and a search box for name, number or area. Columns: Name with record number, Party, Requirement, Location, Contact, Stage, Handled by, and View, Edit, Delete icons. Selecting a row highlights it. Import from Excel button (see 5.9).

### 5.3 Delete

A dialog "Delete <name>'s requirement?" states what will be removed (record, photos, call notes) and who is affected. Buttons: Keep it, Delete requirement. The record goes to a 30-day recycle state that the admin can restore.

### 5.4 Workflow

A board with the stages as columns (default: New, Called, Site visit, Negotiation, Closed). Each card shows party tag, name, short requirement, who it is waiting on (Waiting on our team, Waiting on customer, Waiting on the MD, or Sale registered when closed) and the person handling it. Above the board, three counters: Waiting on our team, Waiting on the customer, Waiting on the MD. Dragging a card changes its stage. Clicking a card opens the form. Filters: time range and team member.

### 5.5 Matches

For one requirement, list properties that fit. Each match shows a photo, title, price and size, a "Fits N of M needs" label, a tick or cross for every need (budget, distance, features), the source file with its type tag (XLSX, PDF, DOCX), the file row or page, and which computer holds it. Buttons: Open file, Plan site visit. The left panel summarises what the customer needs, with Edit requirement. Checked-at time and a Check again button. Footer note: confirm price and availability with the builder before telling the customer.

Matching rules are in `docs/05-ai-and-file-search.md`.

### 5.6 Ask AI

A chat page and an AI search bar on every screen (`Ctrl+K`). The user asks in plain language, for example "Which land above 2 grounds do we have near Sholinganallur?". The answer has a short text, a results table, the files used (with page or row and which computer), and next steps: Match with buyers, Save as Excel, Copy answer. If a computer is offline, show a warning with the number of files not checked. Suggested questions appear above the input box.

### 5.7 Files and sync

- **Shared database**: an admin chooses Google Sheets, a Google Drive folder, or a shared OneDrive Excel workbook. Each connection is independent; changing providers does not copy or migrate existing records.
- **Computers with this app**: table with computer name, folders AI can read, file types, number of files, status (On, synced time or Off since) and Change folders. Add a computer button.
- Message: "AI reads only the folders chosen here. It never changes the files." Sync now button.

### 5.8 Admin: Form settings (admin only)

Left menu section "Admin" with Form settings. Two tabs.

**Form fields**

- Pick Buyer, Seller or Builder form.
- Table of fields: drag handle (lock icon for fields every form needs), field name, input type, Required toggle, Shown toggle, edit pencil. Hidden fields show a "Hidden" tag.
- Side panel for the selected field: Label on the form, Input type, Hint inside the box, rules (Required, Check for 10 digits, Show in the records list, AI can search this field), "Use the same field in" Buyer, Seller, Builder, and Remove from form.
- Add a field dialog: choose one of 12 input types: Short text, Long text, Number, Price range, Mobile number, Dropdown, Auto-match list, Map link, Date, Yes or no, Photos, File. Then Label, the list it takes options from (for Dropdown and Auto-match list), Required, and which forms to add it to.
- Changes stay a **draft**. The header shows "N changes not published". **Preview form** shows the form as staff will see it. **Publish changes** makes the new form live for all computers.

**Dropdown lists**

- Left: all lists (Property types, Sizes, Stages, Areas, Registered builders, Documents, Call with, and any the admin creates), with option counts and where they are used. A box lists "3 new areas to review" typed by staff.
- Right: the selected list with options in order (drag to reorder), usage count ("62 records"), edit and delete, an "Add an option" box, and a toggle "Let staff add new options while typing".
- Deleting an option that records use asks the admin to pick a replacement first.

### 5.9 Import and export

- Import requirements from Excel with a column-mapping step and a preview. Reject rows with invalid mobile numbers and show them in a downloadable error list.
- Export the current list or a search result to Excel.

## 6. Quality requirements

- Open the app and show the requirements list in under 3 seconds from the local cache.
- Handle 20,000 requirements and 100,000 indexed files without freezing the window (virtualised lists, background work).
- Work offline for viewing and editing; sync when the connection returns.
- Two people editing the same record never overwrite each other silently.
- Everything works from the keyboard. Text is readable (WCAG AA).
- Installer for Windows 10 and 11 (`.exe`), with automatic updates later.

## 7. Open questions for the owner (ask before building the related part)

1. Which AI provider and model should Ask AI use, and who pays for it?
2. Should the file index be shared between computers (search all PCs from any PC) or should each PC search only its own files? The recommended design is in `docs/05-ai-and-file-search.md`.
3. Is the Google Sheet the final database, or only the first step before a real database?
4. Does staff login need a password, or is the Windows username enough in version 1?
