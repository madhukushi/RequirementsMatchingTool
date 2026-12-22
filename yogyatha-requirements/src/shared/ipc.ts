import { z } from 'zod';
import type {
  CallNote,
  FormDefinition,
  ListOptionRecord,
  Party,
  Requirement,
  SessionInfo,
  SyncStatus,
  UserRecord,
} from './types';
import type { RequirementDraft, RequirementValuesInput } from './schemas';
import type { Suggestion } from './matching';
import type { AddNoteInput, UpdateNoteInput } from '../main/services/CallNotesService';
import type { AdminFormView } from '../main/services/FormsService';
import type { ListSummary, SuggestResult } from '../main/services/ListsService';
import type {
  DeletedRequirement,
  DraftSummary,
  OpenedRequirement,
  RequirementQuery,
} from '../main/services/RequirementsService';
import type {
  ImportFileInfo,
  ImportOutcome,
  ImportPreview,
  ImportRequest,
  RejectedRow,
} from '../main/services/ExcelService';
import type { ConflictInfo, Resolution } from '../main/storage/SyncEngine';

/** Every IPC handler returns this shape (docs/04 section 8). */
export type IpcResult<T> = { ok: true; data: T } | { ok: false; code: string; message: string };

export const appInfoSchema = z.object({
  name: z.string(),
  version: z.string(),
  electron: z.string(),
  sqlite: z.string(),
});
export type AppInfo = z.infer<typeof appInfoSchema>;

type R<T> = Promise<IpcResult<T>>;

export type {
  Suggestion,
  SuggestResult,
  ListSummary,
  AdminFormView,
  OpenedRequirement,
  DraftSummary,
  DeletedRequirement,
  ImportFileInfo,
  ImportOutcome,
  ImportPreview,
  ImportRequest,
  RejectedRow,
};
export type { ConflictInfo, Resolution, RequirementQuery, RequirementDraft, RequirementValuesInput };

/** The typed bridge exposed to the renderer as `window.api`. */
export interface Api {
  app: {
    info(): R<AppInfo>;
    /** Opens a map link or "lat, lng" in the default browser. Only valid map links are opened. */
    openMap(text: string): R<null>;
  };

  session: {
    current(): R<SessionInfo | null>;
    users(): R<UserRecord[]>;
    /** Demo mode only. */
    switchDemoUser(userId: string): R<SessionInfo>;
  };

  requirements: {
    list(query?: RequirementQuery): R<Requirement[]>;
    /** Live records in the shared database, whatever the filters. */
    count(): R<number>;
    /** The photos and call notes a delete would remove with the record. */
    relatedCounts(id: string): R<{ photos: number; notes: number }>;
    get(id: string): R<OpenedRequirement>;
    drafts(): R<DraftSummary[]>;
    /** Save: keeps the form on this PC only. */
    saveDraft(input: { id?: string; values: RequirementDraft }): R<{ id: string; savedAt: string }>;
    discardDraft(id: string): R<null>;
    /** Save changes: shares the record with the team. Fails with code STALE if someone else saved first. */
    saveChanges(input: {
      id?: string;
      baseVersion?: number;
      force?: boolean;
      values: RequirementValuesInput;
    }): R<Requirement>;
    softDelete(id: string): R<null>;
    /** Admin only. */
    restore(id: string): R<Requirement>;
    /** Admin only. */
    listDeleted(): R<DeletedRequirement[]>;
    /** Admin only. Returns how many records were removed for good. */
    purgeExpired(): R<number>;
  };

  excel: {
    /** Opens the file picker. Returns null when the person cancels. */
    chooseImport(): R<ImportFileInfo | null>;
    previewImport(input: ImportRequest): R<ImportPreview>;
    runImport(input: ImportRequest): R<ImportOutcome>;
    /** Opens the save picker for the rejected rows. Returns null when the person cancels. */
    saveImportErrors(importId: string): R<{ count: number } | null>;
    /** Opens the save picker, then saves what the list shows (the same filters and search). */
    exportList(query?: RequirementQuery): R<{ count: number } | null>;
  };

  callNotes: {
    list(requirementId: string): R<CallNote[]>;
    add(input: AddNoteInput): R<CallNote>;
    update(input: UpdateNoteInput): R<CallNote>;
    remove(id: string): R<null>;
  };

  lists: {
    all(): R<ListSummary[]>;
    options(listKey: string): R<ListOptionRecord[]>;
    suggest(input: { listKey: string; text: string; limit?: number }): R<SuggestResult>;
  };

  forms: {
    /** The live form. Staff never see a draft. */
    get(party: Party): R<FormDefinition>;
    /** Admin only. */
    getAdmin(party: Party): R<AdminFormView>;
    /** Admin only. */
    saveDraft(input: { party: Party; definition: FormDefinition }): R<AdminFormView>;
    /** Admin only. */
    discardDraft(party: Party): R<AdminFormView>;
    /** Admin only. */
    publish(party: Party): R<FormDefinition>;
  };

  sync: {
    status(): R<SyncStatus>;
    syncNow(): R<SyncStatus>;
    conflicts(): R<ConflictInfo[]>;
    resolve(input: { seq: number; resolution: Resolution }): R<SyncStatus>;
    /** Calls back whenever the sync state changes. Returns a function that stops listening. */
    onStatus(callback: (status: SyncStatus) => void): () => void;
  };
}
