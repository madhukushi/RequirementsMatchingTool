// Records and form configuration (docs/03-data-model.md, with the changes in docs/07-decisions.md).

export type Party = 'buyer' | 'seller' | 'builder';
export type Role = 'staff' | 'admin';
export type WaitingOn = 'team' | 'customer' | 'md' | 'none';

/** One tab of the shared workbook. */
export type TableName =
  'requirements' | 'callNotes' | 'photos' | 'formConfig' | 'lists' | 'listOptions' | 'users' | 'auditLog';

export const tableNames: readonly TableName[] = [
  'requirements',
  'callNotes',
  'photos',
  'formConfig',
  'lists',
  'listOptions',
  'users',
  'auditLog',
];

export interface BaseRecord {
  id: string; // ULID
  version: number; // increases by 1 on every save. 0 = created on this PC, not shared yet.
  createdAt: string;
  updatedAt: string;
  updatedBy: string;
  deletedAt?: string;
  deletedBy?: string;
}

export interface Requirement extends BaseRecord {
  number: string; // YR-0148, or a provisional YR-new-7F3A until the record is shared
  createdBy?: string; // user id of the person who added it, shown as "added 18 Dec by Priya S"
  party: Party;
  name: string;
  locationText: string;
  locationId?: string;
  gpsUrl?: string;
  builderText?: string;
  builderId?: string;
  contact: string; // 10 digits, no spaces
  altContact?: string;
  stage: string; // ListOption value from the Stages list
  waitingOn: WaitingOn;
  handledBy: string; // user id
  data: Record<string, unknown>;
  formVersion: number;
  /** The day the next call is due, as YYYY-MM-DD in the local calendar. */
  followUpOn?: string;
  /** Set on records added by an Excel import, so an admin can undo the whole import. */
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

export interface UserRecord extends BaseRecord {
  name: string;
  team: string;
  role: Role;
  email: string;
  active: boolean;
}

export type ListMode = 'fixed' | 'autoMatch';

export interface ListRecord extends BaseRecord {
  key: string; // propertyTypes, sizes, stages, areas, builders, documents, callWith, or custom
  name: string;
  allowNew: boolean;
  mode: ListMode;
}

export type ListOptionStatus = 'active' | 'pending' | 'archived';

export interface ListOptionRecord extends BaseRecord {
  listKey: string;
  label: string;
  value: string; // stable key, never changes when the label is renamed
  position: number;
  status: ListOptionStatus;
  aliases: string[]; // other spellings, for example Tamil names
  meta: Record<string, unknown>; // for builders: projects, phones. For stages: waitingOn.
}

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
  key: string; // stable, never changes after creation
  label: string;
  input: InputType;
  /** Placeholder text. For a Number field it is also shown after the value, for example "sq ft land". */
  hint?: string;
  /** Text shown before the value inside the field, for example "Asking" on a price. */
  prefix?: string;
  required: boolean;
  shown: boolean; // false = hidden but data is kept
  locked?: boolean; // fields every form needs: cannot be removed or hidden
  listKey?: string;
  allowNew?: boolean;
  rules?: { digits?: number; min?: number; max?: number; pattern?: string };
  showInList?: boolean;
  aiSearchable?: boolean;
  /** column = real column on Requirements. data = inside the data JSON. none = stored elsewhere (photos table). */
  storeIn: 'column' | 'data' | 'none';
  columnName?: string;
  group?: string;
  /** Row label for a group of fields, for example "Requirement" for type, size and budget. */
  groupLabel?: string;
}

export interface FormDefinition {
  party: Party;
  version: number; // increases on every publish
  fields: FieldDefinition[]; // in display order
}

export interface FormConfigRecord extends BaseRecord {
  party: Party;
  published: FormDefinition;
  draft: FormDefinition | null;
  publishedAt: string;
  publishedBy: string;
}

export type AuditAction = 'create' | 'update' | 'delete' | 'restore' | 'purge' | 'publishForm' | 'export';

export interface AuditEntry extends BaseRecord {
  at: string;
  userId: string;
  computerId: string;
  action: AuditAction;
  entity: string;
  entityId: string;
  summary: string;
}

export interface RecordByTable {
  requirements: Requirement;
  callNotes: CallNote;
  photos: PhotoRef;
  formConfig: FormConfigRecord;
  lists: ListRecord;
  listOptions: ListOptionRecord;
  users: UserRecord;
  auditLog: AuditEntry;
}

/** One computer that uses the shared database. Listed on the Files and sync screen. */
export interface ComputerInfo {
  id: string;
  name: string;
  userEmail: string;
  lastSeen: string;
  appVersion: string;
  /** Folders AI may read on that computer (phase 9). */
  folders: string[];
  fileTypes: string[];
  fileCount: number;
}

export interface SessionInfo {
  user: UserRecord;
  role: Role;
  /** True while the app runs on sample data (no Google sheet connected yet). */
  demo: boolean;
}

export type SyncStatus =
  | { kind: 'upToDate'; lastSyncedAt?: string }
  | { kind: 'syncing' }
  | { kind: 'offline'; waiting: number }
  /** `waiting` is how many changes have not reached the shared database yet. */
  | { kind: 'problem'; message: string; waiting?: number };
