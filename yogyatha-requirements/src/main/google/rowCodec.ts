import type { TableName } from '../../shared/types';

/** Names of the Sheet tabs, one per table (docs/03 section 1). */
export const tabNames: Record<TableName, string> = {
  requirements: 'Requirements',
  callNotes: 'CallNotes',
  photos: 'Photos',
  formConfig: 'FormConfig',
  lists: 'Lists',
  listOptions: 'ListOptions',
  users: 'Users',
  auditLog: 'AuditLog',
};

/** Columns every new tab starts with, so the Sheet reads well in a browser. More are added when a row carries a new field. */
export const defaultColumns: Record<string, string[]> = {
  Requirements: [
    'number',
    'createdBy',
    'party',
    'name',
    'locationText',
    'locationId',
    'gpsUrl',
    'builderText',
    'builderId',
    'contact',
    'altContact',
    'stage',
    'waitingOn',
    'handledBy',
    'data',
    'formVersion',
    'followUpOn',
    'importId',
    'importFile',
  ],
  CallNotes: ['requirementId', 'callWith', 'body', 'notedAt'],
  Photos: ['requirementId', 'caption', 'driveFileId', 'thumbDriveFileId', 'position'],
  FormConfig: ['party', 'published', 'draft', 'publishedAt', 'publishedBy'],
  Lists: ['key', 'name', 'allowNew', 'mode'],
  ListOptions: ['listKey', 'label', 'value', 'position', 'status', 'aliases', 'meta'],
  Users: ['name', 'team', 'role', 'email', 'active'],
  AuditLog: ['at', 'userId', 'computerId', 'action', 'entity', 'entityId', 'summary'],
};

/** The Computers tab is not a record table. It has no version. */
export const computersTab = 'Computers';
/** Small settings the whole team shares, for example the Drive folder. Key and value columns. */
export const settingsTab = 'Settings';
export const settingsColumns = ['key', 'value'];
export const computerColumns = [
  'id',
  'name',
  'userEmail',
  'lastSeen',
  'appVersion',
  'folders',
  'fileTypes',
  'fileCount',
];

const baseColumns = ['id', 'version', 'createdAt', 'updatedAt', 'updatedBy', 'deletedAt', 'deletedBy'];

/** Columns kept as JSON text, and what an empty cell means for each. */
const jsonColumns: Record<string, unknown> = {
  data: {},
  published: null,
  draft: null,
  aliases: [],
  meta: {},
  folders: [],
  fileTypes: [],
};
const numberColumns = new Set(['version', 'position', 'formVersion', 'fileCount']);
const booleanColumns = new Set(['active', 'allowNew']);

/** First row of a new tab. */
export function headerForTab(tab: string): string[] {
  if (tab === computersTab) return computerColumns;
  if (tab === settingsTab) return settingsColumns;
  return [...baseColumns, ...(defaultColumns[tab] ?? [])];
}

/** Columns in `row` that the header does not have yet. */
export function missingColumns(header: readonly string[], row: Record<string, unknown>): string[] {
  return Object.keys(row).filter((k) => !header.includes(k) && row[k] !== undefined);
}

function toCell(key: string, value: unknown): string | number | boolean {
  if (value === undefined || value === null) return '';
  if (key in jsonColumns) return JSON.stringify(value);
  if (typeof value === 'object') return JSON.stringify(value);
  return value as string | number | boolean;
}

export function encodeRow(
  header: readonly string[],
  row: Record<string, unknown>,
): (string | number | boolean)[] {
  return header.map((key) => toCell(key, row[key]));
}

function fromCell(key: string, cell: unknown): unknown {
  if (key in jsonColumns) {
    if (cell === '' || cell === undefined || cell === null) return structuredClone(jsonColumns[key]);
    try {
      return JSON.parse(String(cell));
    } catch {
      return structuredClone(jsonColumns[key]);
    }
  }
  if (cell === '' || cell === undefined || cell === null) return undefined;
  if (numberColumns.has(key)) return Number(cell);
  if (booleanColumns.has(key)) return cell === true || String(cell).toUpperCase() === 'TRUE';
  // A phone number someone retyped in the browser may come back as a number. Everything else is text.
  return typeof cell === 'string' ? cell : String(cell);
}

/** Builds a record from a sheet row. Columns the header does not name are ignored. */
export function decodeRow(header: readonly string[], cells: readonly unknown[]): Record<string, unknown> {
  const row: Record<string, unknown> = {};
  header.forEach((key, i) => {
    if (!key) return;
    const value = fromCell(key, cells[i]);
    if (value !== undefined) row[key] = value;
  });
  return row;
}

/** "A", "B", ... "AA" for a 1-based column number. */
export function columnLetter(n: number): string {
  let s = '';
  for (let x = n; x > 0; x = Math.floor((x - 1) / 26)) s = String.fromCharCode(65 + ((x - 1) % 26)) + s;
  return s;
}
