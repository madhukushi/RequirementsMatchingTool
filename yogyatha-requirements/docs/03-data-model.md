# 03 Data model

All shared data lives behind `StorageAdapter` (see `docs/04-architecture.md`). Google Sheets uses one tab per table; Google Drive stores JSON records in table folders; OneDrive uses one shared Excel workbook with a worksheet per table. The same model and record types are used by each provider.

Rules for every table:

- First columns are always `id`, `version`, `createdAt`, `updatedAt`, `updatedBy`.
- `id` is a ULID (sortable, no clashes between computers). The visible record number (YR-0148) is a separate column.
- Dates are ISO 8601 text in UTC. Show them in Asia/Kolkata time.
- Never delete rows. Set `deletedAt` (soft delete). The admin can clear it within 30 days.

## 1. Tables (Sheet tabs)

Two more tabs are not tables of records: `Computers` (id, name, userEmail, lastSeen, appVersion, folders, fileTypes, fileCount) and `Settings` (key, value). See docs/04.

### Requirements

One row for each buyer, seller or builder requirement.

| Column                                       | Type      | Notes                                                                                                                      |
| -------------------------------------------- | --------- | -------------------------------------------------------------------------------------------------------------------------- |
| id, version, createdAt, updatedAt, updatedBy |           | Common columns                                                                                                             |
| number                                       | text      | `YR-0148`, unique, increases by one                                                                                        |
| createdBy                                    | text      | User id of the person who added the record ("added 18 Dec by Priya S")                                                     |
| party                                        | enum      | `buyer`, `seller`, `builder`                                                                                               |
| name                                         | text      | Customer or builder name. Shown as the record title.                                                                       |
| locationText                                 | text      | What is shown, matched or typed                                                                                            |
| locationId                                   | text      | Link to `Areas` list option, empty if kept as typed                                                                        |
| gpsUrl                                       | text      | Map link or `lat, lng`                                                                                                     |
| builderText                                  | text      | Builder name as shown                                                                                                      |
| builderId                                    | text      | Link to `Builders` if registered                                                                                           |
| contact                                      | text      | 10 digits, no spaces stored                                                                                                |
| altContact                                   | text      | Optional, 10 digits                                                                                                        |
| stage                                        | text      | Option id from the Stages list                                                                                             |
| waitingOn                                    | enum      | `team`, `customer`, `md`, `none`                                                                                           |
| handledBy                                    | text      | User id                                                                                                                    |
| data                                         | JSON text | Values of every other configured field, keyed by field key (see section 3)                                                 |
| formVersion                                  | number    | Version of the form configuration that created the record                                                                  |
| followUpOn                                   | text      | Optional. The day the next call is due, `YYYY-MM-DD` in the local calendar (docs/07 section F)                             |
| importId, importFile                         | text      | Optional. Set on records added by an Excel import, so an admin can undo the whole import within 7 days (docs/07 section F) |
| deletedAt, deletedBy                         | text      | Soft delete                                                                                                                |

Common, searchable fields are real columns. Anything an admin adds later goes into `data`.

### CallNotes

| Column         | Notes                          |
| -------------- | ------------------------------ |
| common columns |                                |
| requirementId  | Link to Requirements           |
| callWith       | `buyer`, `seller` or `builder` |
| body           | Text of the note               |
| notedAt        | When the call happened         |
| deletedAt      | Soft delete                    |

### Photos

| Column           | Notes                                      |
| ---------------- | ------------------------------------------ |
| common columns   |                                            |
| requirementId    | Link to Requirements                       |
| caption          | Short text, for example "Front view"       |
| driveFileId      | Id of the image in the shared Drive folder |
| thumbDriveFileId | Small version for lists                    |
| position         | Order within the record                    |
| deletedAt        | Soft delete                                |

Images are stored as files in a shared Drive folder `Yogyatha/Photos/<record number>/`. Never put image data inside the Sheet.

A photo is first created on this PC with an empty `driveFileId`. The sync engine uploads the picture and the thumbnail, then sends the row, so a row in the shared database always has a real file id. Replacing a picture creates a new photo (same caption and position) and deletes the old one. A draft can also carry `pendingPhotos` (`{ id, caption }`) for pictures added before the record is shared. Their files wait on this PC and become photos when the record is saved.

### FormConfig

One row per form. The row holds a published configuration and an optional draft.

| Column                   | Notes                                                  |
| ------------------------ | ------------------------------------------------------ |
| common columns           |                                                        |
| party                    | `buyer`, `seller`, `builder`                           |
| published                | JSON text, the live `FormDefinition`                   |
| draft                    | JSON text, empty when there are no unpublished changes |
| publishedAt, publishedBy |                                                        |

### Lists

| Column         | Notes                                                                                             |
| -------------- | ------------------------------------------------------------------------------------------------- |
| common columns |                                                                                                   |
| key            | `propertyTypes`, `sizes`, `stages`, `areas`, `builders`, `documents`, `callWith`, or a custom key |
| name           | Display name                                                                                      |
| allowNew       | true or false, whether staff can add options while typing                                         |
| mode           | `fixed` or `autoMatch`                                                                            |
| usedIn         | Text summary, computed                                                                            |

### ListOptions

| Column         | Notes                                                                                                                                                                                   |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| common columns |                                                                                                                                                                                         |
| listKey        | Link to Lists                                                                                                                                                                           |
| label          | Shown to staff                                                                                                                                                                          |
| value          | Stable key (never changes when the label is renamed)                                                                                                                                    |
| position       | Order                                                                                                                                                                                   |
| status         | `active`, `pending` (typed by staff, waiting for admin review) or `archived`                                                                                                            |
| aliases        | JSON text, a list of other spellings (for example Tamil names). Typed text is matched against the label and every alias after lowercasing and removing spaces, dots, commas and dashes. |
| meta           | JSON text. Builders: `projects`, phones. Stages: `waitingOn` (who acts next) and `protected` (first and last stage).                                                                    |

### Users

`id`, `name`, `team`, `role` (`staff` or `admin`), `email`, `active`.

### Computers

`id`, `name`, `owner`, `appVersion`, `lastSeenAt`, `fileCount`, `folders` (JSON text), `fileTypes`, `aiEnabled`, `indexUpdatedAt`.

### AuditLog

Append only. `at`, `userId`, `computerId`, `action` (`create`, `update`, `delete`, `restore`, `publishForm`, `export`), `entity`, `entityId`, `summary`. Never edit or delete rows.

### Matches (cache)

`requirementId`, `sourceFileId`, `title`, `price`, `size`, `score`, `needsMet` (JSON), `needsMissed` (JSON), `checkedAt`. Safe to delete and rebuild.

## 2. TypeScript types (`src/shared/types.ts`)

```ts
export type Party = 'buyer' | 'seller' | 'builder';
export type Role = 'staff' | 'admin';
export type WaitingOn = 'team' | 'customer' | 'md' | 'none';

export interface BaseRecord {
  id: string; // ULID
  version: number; // increases by 1 on every save
  createdAt: string;
  updatedAt: string;
  updatedBy: string;
  deletedAt?: string;
}

export interface Requirement extends BaseRecord {
  number: string; // YR-0148
  party: Party;
  name: string;
  locationText: string;
  locationId?: string;
  gpsUrl?: string;
  builderText?: string;
  builderId?: string;
  contact: string; // 10 digits
  altContact?: string;
  stage: string;
  waitingOn: WaitingOn;
  handledBy: string;
  data: Record<string, unknown>;
  formVersion: number;
  followUpOn?: string;
  importId?: string;
  importFile?: string;
}

export interface CallNote extends BaseRecord {
  requirementId: string;
  callWith: Party;
  body: string;
  notedAt: string;
}

export interface PhotoRef extends BaseRecord {
  requirementId: string;
  caption: string;
  driveFileId: string;
  thumbDriveFileId?: string;
  position: number;
}
```

## 3. Version rules

- A record created on this PC has `version` 0 until it is shared. The shared database sets 1.
- A local edit keeps the version the user opened (the base version). The shared database raises it by one when the edit is pushed. If the stored version is higher than the base version, the push fails with a conflict.
- While offline the record number is provisional (`YR-new-7F3A`). The shared database assigns the real `YR-0148` when the record is first pushed.
- Saving changes to a record that changed since it was opened fails with `STALE` unless the user chooses to save anyway.

## 4. Form configuration

Forms are described as data. The form renderer reads a `FormDefinition` and draws the fields. The admin screens edit it.

```ts
export type InputType =
  | 'shortText'
  | 'longText'
  | 'number'
  | 'priceRange'
  | 'mobile'
  | 'dropdown'
  | 'autoMatch'
  | 'mapLink'
  | 'date'
  | 'yesNo'
  | 'photos'
  | 'file'
  | 'partySwitch'
  | 'chips'
  | 'multiField';

export interface FieldDefinition {
  key: string; // stable, e.g. "altContact". Never changes after creation.
  label: string; // shown on the form
  input: InputType;
  hint?: string; // placeholder text. On a Number field it is also shown after the value ("sq ft land")
  prefix?: string; // text inside the field before the value ("Asking" on a price)
  required: boolean;
  shown: boolean; // false = hidden but data is kept
  locked?: boolean; // true for fields every form needs (cannot be removed or hidden)
  listKey?: string; // for dropdown, autoMatch and chips
  allowNew?: boolean; // autoMatch: keep what was typed
  rules?: {
    digits?: number; // 10 for mobile; absent means no length check
    min?: number;
    max?: number;
    pattern?: string;
  };
  showInList?: boolean; // adds a column on the Requirements page
  aiSearchable?: boolean; // included in Ask AI and matching
  storeIn: 'column' | 'data' | 'none'; // real column, inside the data JSON, or stored elsewhere (photos table)
  columnName?: string; // when storeIn is "column"
  group?: string; // for multiField rows, e.g. "requirement" holds type, size, budget
  groupLabel?: string; // row label for the group, e.g. "Requirement"
}

export interface FormDefinition {
  party: Party;
  version: number; // increases on every publish
  fields: FieldDefinition[]; // in display order
}
```

### Default Buyer form

Every form starts with a locked **Name** field (docs/07 decision 5). The Builder form calls it "Builder" and uses `autoMatch` on the Builders list. In the design the party switch ("This is for") is the first row and the name is the page title. The form shows the Name row straight after the party switch (the Builder form's "Builder" row is that row), and the page title shows the saved name. The `photos` field has `storeIn: "none"`: the Photos table is the only source of truth.

```json
{
  "party": "buyer",
  "version": 1,
  "fields": [
    {
      "key": "party",
      "label": "This is for",
      "input": "partySwitch",
      "required": true,
      "shown": true,
      "locked": true,
      "storeIn": "column",
      "columnName": "party"
    },
    {
      "key": "location",
      "label": "Location",
      "input": "autoMatch",
      "listKey": "areas",
      "allowNew": true,
      "required": true,
      "shown": true,
      "showInList": true,
      "aiSearchable": true,
      "storeIn": "column",
      "columnName": "locationText"
    },
    {
      "key": "gpsUrl",
      "label": "GPS URL",
      "input": "mapLink",
      "required": false,
      "shown": true,
      "storeIn": "column",
      "columnName": "gpsUrl"
    },
    {
      "key": "builder",
      "label": "Builder",
      "input": "autoMatch",
      "listKey": "builders",
      "allowNew": true,
      "required": false,
      "shown": true,
      "aiSearchable": true,
      "storeIn": "column",
      "columnName": "builderText"
    },
    {
      "key": "contact",
      "label": "Contact",
      "input": "mobile",
      "hint": "10-digit mobile number",
      "required": true,
      "shown": true,
      "rules": { "digits": 10 },
      "showInList": true,
      "storeIn": "column",
      "columnName": "contact"
    },
    {
      "key": "altContact",
      "label": "Alternate contact",
      "input": "mobile",
      "hint": "Optional",
      "required": false,
      "shown": true,
      "rules": { "digits": 10 },
      "storeIn": "column",
      "columnName": "altContact"
    },
    {
      "key": "propertyType",
      "label": "Property type",
      "input": "dropdown",
      "listKey": "propertyTypes",
      "required": true,
      "shown": true,
      "group": "requirement",
      "aiSearchable": true,
      "storeIn": "data"
    },
    {
      "key": "size",
      "label": "Size",
      "input": "dropdown",
      "listKey": "sizes",
      "required": false,
      "shown": true,
      "group": "requirement",
      "aiSearchable": true,
      "storeIn": "data"
    },
    {
      "key": "budget",
      "label": "Budget",
      "input": "priceRange",
      "required": true,
      "shown": true,
      "group": "requirement",
      "aiSearchable": true,
      "storeIn": "data"
    },
    {
      "key": "details",
      "label": "Details",
      "input": "longText",
      "hint": "What are they looking for?",
      "required": false,
      "shown": true,
      "aiSearchable": true,
      "storeIn": "data"
    },
    {
      "key": "photos",
      "label": "Photos",
      "input": "photos",
      "required": false,
      "shown": true,
      "storeIn": "data"
    }
  ]
}
```

The Seller and Builder defaults follow the field lists in `docs/01-product-requirements.md` section 5.1. Create all three in `src/shared/defaultForms.ts`.

### Input type behaviour

| Input type              | Behaviour                                                                                                                                                     |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `shortText`, `longText` | Plain text. Long text is a multi-line box (minimum 3 lines).                                                                                                  |
| `number`                | Digits only, optional min and max.                                                                                                                            |
| `priceRange`            | Two numbers, shown as "₹95 lakh to ₹1.1 crore". Store rupees as numbers. Accept typing like "95L", "1.1cr".                                                   |
| `mobile`                | Digits only, spaces allowed while typing, stored without spaces, must be exactly `rules.digits` long. Format as `98400 00112` on screen.                      |
| `dropdown`              | Choose from `listKey` options. Cannot type new values.                                                                                                        |
| `autoMatch`             | Suggest options from `listKey` while typing, show counts, keep typed text when no option is chosen (if `allowNew`). New text creates a `pending` list option. |
| `mapLink`               | Accepts a map URL or `lat, lng`. Validate it. Shows an Open map button.                                                                                       |
| `date`                  | Date picker, shown as `22 Dec 2026`.                                                                                                                          |
| `yesNo`                 | Two-state toggle.                                                                                                                                             |
| `photos`                | See the photo rules in the requirements.                                                                                                                      |
| `file`                  | One PDF, Word, Excel or PowerPoint file (up to 25 MB) with a type tag, View and Replace. Stored in the shared Drive folder.                                   |
| `chips`                 | Several choices shown as chips from `listKey`.                                                                                                                |

### Publishing rules

1. Admin edits create or update `FormConfig.draft`. Staff never see a draft.
2. Publish writes `draft` into `published`, increases `version` by 1, clears `draft` and writes an `AuditLog` entry.
3. Records keep the `formVersion` they were saved with. A record opened under a newer form shows new fields empty.
4. Hiding a field never deletes its data. Removing a field from a form keeps the value in `data`.
5. A field `key` is never reused for a different meaning.
6. Locked fields (This is for, Location, Contact) cannot be hidden or removed.

The value of a `file` field in `data` is `{ id, name, type, driveFileId? }`. The file is first kept on this PC, and the sync engine uploads it to `Files/<record number>/` before the record is sent. A replaced file stays in the shared folder; the files are deleted when a deleted record is removed for good (30 days).
