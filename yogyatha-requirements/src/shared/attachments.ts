/** Rules and shapes for the file in a File field, such as the Brochure. Used by the main process and the screens. */

export const attachmentTypes = ['PDF', 'DOCX', 'XLSX', 'PPTX'] as const;
export type AttachmentType = (typeof attachmentTypes)[number];

export const maxAttachmentBytes = 25 * 1024 * 1024;

/**
 * What a File field stores in the record. `driveFileId` is added once the file is in the shared folder. A file is only
 * ever named by its `id`: the screen never sees where it is kept.
 */
export interface FileValue {
  id?: string;
  name: string;
  type: string;
  driveFileId?: string;
}

export const isFileValue = (v: unknown): v is FileValue =>
  typeof v === 'object' &&
  v !== null &&
  !Array.isArray(v) &&
  typeof (v as FileValue).name === 'string' &&
  typeof (v as FileValue).type === 'string';

const startsWith = (data: Uint8Array, text: string): boolean =>
  [...text].every((ch, i) => data[i] === ch.charCodeAt(0));

/** The type of a file, or null when it may not be added. The first bytes must agree with the name. */
export function attachmentTypeOf(name: string, data: Uint8Array): AttachmentType | null {
  const ext = /\.([a-z]+)$/i.exec(name)?.[1]?.toUpperCase();
  const type = attachmentTypes.find((t) => t === ext);
  if (!type) return null;
  // Word, Excel and PowerPoint files are zip files.
  return startsWith(data, type === 'PDF' ? '%PDF' : 'PK\u0003\u0004') ? type : null;
}

/** The files in a record's data, by the key of their field. */
export function filesIn(data: Record<string, unknown> | undefined): [string, FileValue][] {
  return Object.entries(data ?? {}).filter((e): e is [string, FileValue] => isFileValue(e[1]));
}
