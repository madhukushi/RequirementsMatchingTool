import { z } from 'zod';
import type {
  CallNote,
  FormDefinition,
  ListOptionRecord,
  ListRecord,
  Party,
  Requirement,
  SessionInfo,
  SyncStatus,
  UserRecord,
} from './types';
import type { RequirementDraft, RequirementValuesInput } from './schemas';
import type { Suggestion } from './matching';
import type { MatchesView, MatchSummary } from './matches';
import type { FileValue } from './attachments';
import type { AddPhotosResult, PhotoImageKind, PhotoSkip, PhotoView } from './photos';
import type { AttachResult, AttachStagedInput } from '../main/services/PhotosService';
import type { AddNoteInput, UpdateNoteInput } from '../main/services/CallNotesService';
import type { AddFieldInput, AdminForms, AdminFormView } from '../main/services/FormsService';
import type { ListSummary, SuggestResult } from '../main/services/ListsService';
import type { AdminListSummary, AdminOption, PendingOption } from '../main/services/ListsAdminService';
import type {
  DeletedRequirement,
  DraftSummary,
  DuplicateMatch,
  FollowUpCounts,
  OpenedRequirement,
  RecentImport,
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
import type { SetupStatus, SetupStage } from '../main/google/ConnectionService';
import type { AiDownload, AiStatus, AskAnswer, AskFound, AskSuggestion } from './ask';
import type { IndexOverview, IndexProgress, SearchHit } from './files';
import type { FilesOverview } from '../main/services/FilesService';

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
  AdminForms,
  AddFieldInput,
  AdminListSummary,
  AdminOption,
  PendingOption,
  OpenedRequirement,
  DraftSummary,
  DeletedRequirement,
  DuplicateMatch,
  FollowUpCounts,
  RecentImport,
  ImportFileInfo,
  ImportOutcome,
  ImportPreview,
  ImportRequest,
  RejectedRow,
};
export type { FilesOverview, SetupStage, SetupStatus };
export type { ConflictInfo, Resolution, RequirementQuery, RequirementDraft, RequirementValuesInput };

/** The typed bridge exposed to the renderer as `window.api`. */
/** A file dropped on the window: its name and contents. */
export interface DroppedFile {
  name: string;
  data: Uint8Array;
}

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
    /** Moves a card on the Workflow board. Waiting on follows the stage. Fails with code STALE if someone else saved first. */
    moveStage(input: { id: string; stage: string; baseVersion?: number }): R<Requirement>;
    softDelete(id: string): R<null>;
    /** Admin only. */
    restore(id: string): R<Requirement>;
    /** Admin only. */
    listDeleted(): R<DeletedRequirement[]>;
    /** Admin only. Returns how many records were removed for good. */
    purgeExpired(): R<number>;
    /** Other records with this mobile number, for the "already has a record" warning. */
    duplicates(contact: string, exceptId?: string): R<DuplicateMatch[]>;
    /** The signed-in person's follow-ups that are due today or past due. */
    followUpCounts(): R<FollowUpCounts>;
    /** Admin only. Imports of the last 7 days that can still be undone. */
    recentImports(): R<RecentImport[]>;
    /** Admin only. Deletes every live record of one import. Returns how many. */
    undoImport(importId: string): R<number>;
    /** Opens a WhatsApp chat with the record's contact number in the browser. */
    openWhatsApp(id: string): R<null>;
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
    /** Stops a running import after the batch it is on. */
    cancelImport(importId: string): R<null>;
  };

  callNotes: {
    list(requirementId: string): R<CallNote[]>;
    add(input: AddNoteInput): R<CallNote>;
    update(input: UpdateNoteInput): R<CallNote>;
    remove(id: string): R<null>;
  };

  matches: {
    /** The saved matches for a requirement. They are rebuilt first when the record or the files changed. */
    view(requirementId: string): R<MatchesView>;
    /** Check again: runs the rules now. */
    check(requirementId: string): R<MatchesView>;
    /** The match count for the strip on the forms. */
    summary(requirementId: string): R<MatchSummary>;
    /** Hides a match marked wrong (or shows it again). Later runs leave hidden matches out. */
    markWrong(input: { requirementId: string; targetId: string; wrong: boolean }): R<MatchesView>;
    /** Brings back every match that was marked wrong for this record. */
    showHidden(requirementId: string): R<MatchesView>;
    /** Adds a call note for the buyer and moves them to Site visit. `targetId` is the property, or the buyer when a seller or builder is open. */
    planSiteVisit(input: {
      requirementId: string;
      targetId: string;
    }): R<{ requirementId: string; stageMoved: boolean }>;
    /** Opens the property's file on this computer. The window names the property, never a path. */
    openFile(propertyId: string): R<null>;
  };
  photos: {
    list(requirementId: string): R<PhotoView[]>;
    /** Opens the picker. null means the person closed it without choosing. */
    choose(requirementId: string): R<AddPhotosResult | null>;
    addDropped(requirementId: string, files: DroppedFile[]): R<AddPhotosResult>;
    /** For a requirement that is not shared yet. `room` is how many more photos the form can take. */
    chooseStaged(room: number): R<AddPhotosResult | null>;
    stageDropped(files: DroppedFile[], room: number): R<AddPhotosResult>;
    discardStaged(ids: string[]): R<null>;
    attachStaged(input: AttachStagedInput): R<AttachResult>;
    update(input: { id: string; caption: string }): R<PhotoView>;
    remove(id: string): R<null>;
    chooseReplacement(id: string): R<{ photo: PhotoView; skipped: PhotoSkip[] } | null>;
    replaceDropped(id: string, file: DroppedFile): R<{ photo: PhotoView; skipped: PhotoSkip[] }>;
    reorder(input: { requirementId: string; order: string[] }): R<PhotoView[]>;
    image(id: string, kind: PhotoImageKind): R<{ dataUrl: string }>;
    retry(): R<null>;
  };

  lists: {
    all(): R<ListSummary[]>;
    options(listKey: string): R<ListOptionRecord[]>;
    suggest(input: { listKey: string; text: string; limit?: number }): R<SuggestResult>;
    /** Admin only. Every list with its option count, pending count and where it is used. */
    adminOverview(): R<AdminListSummary[]>;
    /** Admin only. The options staff can pick, with how many records use each. */
    adminOptions(listKey: string): R<AdminOption[]>;
    /** Admin only. Options typed by staff that wait for review. */
    pending(listKey: string): R<PendingOption[]>;
    createList(input: { name: string; allowNew?: boolean }): R<ListRecord>;
    renameList(input: { listKey: string; name: string }): R<ListRecord>;
    setAllowNew(input: { listKey: string; allowNew: boolean }): R<ListRecord>;
    addOption(input: { listKey: string; label: string }): R<ListOptionRecord>;
    renameOption(input: { id: string; label: string }): R<ListOptionRecord>;
    /** `ids` is the new order of the options staff can pick. */
    reorder(input: { listKey: string; ids: string[] }): R<AdminOption[]>;
    /** Returns how many records moved to the replacement. */
    deleteOption(input: { id: string; replacementId?: string }): R<number>;
    approvePending(id: string): R<ListOptionRecord>;
    /** Returns how many records were corrected. */
    mergePending(input: { id: string; intoId: string }): R<number>;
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
    /** Admin only. All three forms with their drafts, and the number of unpublished changes. */
    adminAll(): R<AdminForms>;
    /** Admin only. Saves the drafts of the given forms together. */
    saveDrafts(definitions: FormDefinition[]): R<AdminForms>;
    /** Admin only. Adds a new field to the drafts of the chosen forms. */
    addField(input: AddFieldInput): R<AdminForms>;
    /** Admin only. */
    discardAll(): R<AdminForms>;
    /** Admin only. Makes every draft live. */
    publishAll(): R<AdminForms>;
  };

  /** Signing in to Google and choosing the shared Sheet. Works before the app has opened. */
  connection: {
    status(): R<SetupStatus>;
    /** Opens Google's sign-in page in the browser and waits for the person to finish. */
    signIn(): R<SetupStatus>;
    cancelSignIn(): R<null>;
    signOut(): R<SetupStatus>;
    /** Opens Microsoft's sign-in page for the saved OneDrive connection. */
    signInOneDrive(): R<SetupStatus>;
    cancelOneDriveSignIn(): R<null>;
    signOutOneDrive(): R<SetupStatus>;
    /** Makes a new shared Sheet and Drive folder. The signed-in person becomes the first admin. */
    createSheet(input: { title?: string }): R<SetupStatus>;
    connectSheet(input: { link: string }): R<SetupStatus>;
    /** Creates or connects this computer to a shared Google Drive folder. Empty link reuses saved settings or creates one. */
    useGoogleDrive(input: { folderLink?: string }): R<SetupStatus>;
    /** Creates or connects this computer to a shared OneDrive workbook. Empty link reuses saved settings or creates one. */
    useOneDrive(input: { workbookLink?: string }): R<SetupStatus>;
    /** Switches this computer to its saved Google Sheet, or opens the Google setup flow if none is configured. */
    useGoogleSheet(): R<SetupStatus>;
    /** Admin only once the app is open. Stops using the current Sheet on this computer. */
    forgetSheet(): R<SetupStatus>;
    /** Tries again to open the app after "no access" or "sign in again". */
    retry(): R<SetupStatus>;
    /** Demo copies only: leaves the sample data and starts the Google set-up. */
    useGoogle(): R<SetupStatus>;
    onChanged(callback: (status: SetupStatus) => void): () => void;
  };

  files: {
    overview(): R<FilesOverview>;
    test(): R<{ ok: boolean; message?: string }>;
  };

  index: {
    overview(): R<IndexOverview>;
    acceptConsent(): R<IndexOverview>;
    /** null means the person closed the folder picker without choosing. */
    chooseFolder(): R<IndexOverview | null>;
    removeFolder(id: string): R<IndexOverview>;
    setPaused(paused: boolean): R<IndexOverview>;
    readAgain(): R<IndexOverview>;
    search(input: { query: string; limit?: number }): R<SearchHit[]>;
    /** Calls back while files are being read. Returns a function that stops listening. */
    onProgress(callback: (progress: IndexProgress) => void): () => void;
  };

  attachments: {
    /** Opens the picker and keeps a copy of the chosen file on this PC. null means nothing was chosen. */
    choose(): R<FileValue | null>;
    /** Opens a file of the record in its own program. The window names the file by its id, never by a path. */
    open(input: { fileId: string; requirementId?: string }): R<null>;
  };

  ask: {
    suggestions(): R<AskSuggestion[]>;
    /** What the records and the files on this computer say. Quick, and needs no AI. */
    find(input: { question: string }): R<AskFound>;
    /** A sentence from the AI about an answer. Can take a minute or more on an office computer. */
    explain(answerId: string): R<AskAnswer>;
    cancel(): R<null>;
    matchBuyers(answerId: string): R<AskFound>;
    openSource(input: { answerId: string; sourceId: string }): R<null>;
    /** Opens the save picker. null means the person closed it. */
    saveExcel(input: { answerId: string; headers: string[] }): R<{ count: number } | null>;
    status(): R<AiStatus & { download: AiDownload }>;
    download(): R<AiStatus>;
    /** Opens the Ollama download page in the browser. */
    openSite(): R<null>;
    onDownload(callback: (download: AiDownload) => void): () => void;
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
