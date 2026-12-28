import type { SourceFileType } from './properties';

/** File search (docs/05 section 2). Shared between the main process and the Files and sync screen. */

export const indexedExtensions = ['pdf', 'docx', 'xlsx', 'pptx', 'md', 'txt'] as const;
export type IndexedExtension = (typeof indexedExtensions)[number];

/** Larger files are skipped. */
export const maxFileBytes = 50 * 1024 * 1024;

/** The tag shown for an extension. Plain text files share the MD tag. */
export const fileTypeOf = (ext: IndexedExtension): SourceFileType =>
  ext === 'txt' ? 'MD' : (ext.toUpperCase() as SourceFileType);

/**
 * Which computers' files a search looks at. Version 1 has only this one (docs/07 decision 4). A shared index would add
 * another value here.
 */
export type SearchScope = 'thisComputer';

export interface FolderInfo {
  /** A stable id for the Remove button, so the screen never sends a path back. */
  id: string;
  path: string;
  fileCount: number;
}

export type IndexState = 'idle' | 'scanning' | 'indexing' | 'paused';

export interface IndexProgress {
  state: IndexState;
  /** Files whose text is in the index. */
  indexed: number;
  /** Files found but not read yet. */
  waiting: number;
  lastRunAt: string | null;
  /** Files with no text to read (scans). Version 1 has no OCR. */
  needsOcr: number;
  /** Files that could not be opened or read. */
  unreadable: number;
  tooBig: number;
}

export interface IndexOverview {
  /** The admin has accepted the one-time message about what AI reads on this computer. */
  consented: boolean;
  folders: FolderInfo[];
  /** Tags of the kinds of files in the index, for the table. */
  fileTypes: SourceFileType[];
  fileCount: number;
  progress: IndexProgress;
}

export interface SearchHit {
  fileId: number;
  fileName: string;
  fileType: SourceFileType;
  /** "page 6", "Land list.xlsx, row 34" is built by the screen from the file name and this. */
  location: string;
  snippet: string;
  computerName: string;
}
