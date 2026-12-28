import type { SearchScope } from './files';
import type { SourceFileType } from './properties';
import type { Party } from './types';

/** Ask AI (docs/05 section 4, docs/07 section N). Shared between the main process and the Ask AI page. */

/** Longest question that is accepted. */
export const maxQuestionLength = 500;
/** Most rows shown in one results table. */
export const maxTableRows = 30;

export interface AskSource {
  /** "S1", "S2": how the AI names a source. */
  id: string;
  kind: 'file' | 'record';
  /** The file name, or the name on the record. */
  title: string;
  /** "row 22", "page 3", or the record number. */
  place: string;
  fileType?: SourceFileType;
  party?: Party;
  /** The computer that holds the file. */
  computerName?: string;
  /** Set for a record, so the screen can open it. */
  requirementId?: string;
}

export type AskColumn =
  | 'property'
  | 'plot'
  | 'size'
  | 'price'
  | 'ready'
  | 'name'
  | 'wants'
  | 'area'
  | 'lastCall'
  | 'handledBy'
  | 'fits';

export interface AskTable {
  columns: AskColumn[];
  rows: { cells: string[]; sourceId: string }[];
  /** All the rows that were found. Can be more than `rows` holds. */
  total: number;
}

/** What kind of answer this is, so the screen can word the first line. */
export type AskKind = 'properties' | 'people' | 'notCalled' | 'matchBuyers' | 'files' | 'reply' | 'nothing';

/** What the app found by itself, before any AI. Every value comes straight from the records and files. */
export interface AskFound {
  id: string;
  question: string;
  kind: AskKind;
  /** For `notCalled`: how many days were looked at. */
  days?: number;
  table: AskTable | null;
  sources: AskSource[];
  /** Short pieces of text from files, for when there is no AI. */
  excerpts: { sourceId: string; text: string }[];
  /** True when an AI sentence would add something. */
  wantsAi: boolean;
  /** True when "Match with buyers" can be used on this answer. */
  canMatchBuyers: boolean;
  scope: SearchScope;
  checked: { files: number; fileTypes: SourceFileType[] };
  /** Files on this computer that are found but not read yet. */
  waiting: number;
  /** Other computers that are off, whose files were not checked. */
  off: { name: string; files: number }[];
}

export type AskAnswer =
  | { status: 'ok'; text: string; sourceIds: string[] }
  /** The AI is not installed, not running, or has no model. */
  | { status: 'unavailable' }
  | { status: 'tooSlow' }
  /** The AI said something the records and files do not support, so it is not shown. */
  | { status: 'unsupported' }
  | { status: 'cancelled' };

export type AskSuggestion =
  { kind: 'notCalledThisWeek' } | { kind: 'draftReply'; name: string } | { kind: 'buildersReady' };

export type AiState = 'ready' | 'noModel' | 'notRunning';

export interface AiStatus {
  state: AiState;
  model: string;
}

/** 0 to 100, or null when the size is not known yet. */
export interface AiDownload {
  running: boolean;
  percent: number | null;
}
