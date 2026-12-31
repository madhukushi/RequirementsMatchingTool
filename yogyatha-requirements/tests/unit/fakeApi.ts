import { ZodError } from 'zod';
import type { Api, IpcResult, SetupStatus } from '../../src/shared/ipc';
import { addNoteSchema, updateNoteSchema } from '../../src/main/services/CallNotesService';
import { addFieldSchema } from '../../src/main/services/FormsService';
import {
  addOptionSchema,
  allowNewSchema,
  createListSchema,
  deleteOptionSchema,
  mergePendingSchema,
  renameListSchema,
  renameOptionSchema,
  reorderSchema,
} from '../../src/main/services/ListsAdminService';
import {
  attachStagedSchema,
  reorderPhotosSchema,
  type IncomingFile,
} from '../../src/main/services/PhotosService';
import { ServiceError } from '../../src/main/services/errors';
import { markWrongSchema, planVisitSchema } from '../../src/main/services/MatchService';
import { importRequestSchema } from '../../src/main/services/ExcelService';
import {
  requirementQuerySchema,
  moveStageSchema,
  saveChangesSchemaForIpc,
  saveDraftSchema,
} from '../../src/main/services/RequirementsService';
import type { makeBackendRig } from './helpers';

type Rig = Awaited<ReturnType<typeof makeBackendRig>>;

async function wrap<T>(fn: () => T | Promise<T>): Promise<IpcResult<T>> {
  try {
    return { ok: true, data: await fn() };
  } catch (err) {
    if (err instanceof ServiceError) return { ok: false, code: err.code, message: err.message };
    if (err instanceof ZodError)
      return { ok: false, code: 'VALIDATION', message: err.issues[0]?.message ?? 'invalid' };
    throw err;
  }
}

/**
 * A window.api for component tests. It calls the real services on sample data and checks the input with the same
 * Zod schemas as the IPC handlers, so a test sees the same results as the app.
 */
export function installFakeApi(rig: Rig) {
  const opened: string[] = [];
  const whatsApp: string[] = [];
  const providerCalls: string[] = [];
  const setupStatus: SetupStatus = {
    stage: 'ready',
    email: 'admin@example.com',
    sheetUrl: null,
    message: null,
    demoAvailable: true,
  };
  /** Where the file pickers "save" and "open". Tests set these. */
  const files: {
    folder?: string;
    import?: string;
    errors?: string;
    export?: string;
    photos?: IncomingFile[] | null;
    attachment?: IncomingFile | null;
  } = {};
  const api = {
    app: {
      info: () => wrap(() => ({ name: 'test', version: '0', electron: '0', sqlite: '0' })),
      openMap: (text: string) => wrap(() => (opened.push(text), null)),
    },
    session: {
      current: () => wrap(() => rig.session.current()),
      users: () => wrap(() => rig.session.users()),
      switchDemoUser: (id: string) => wrap(() => rig.session.switchDemoUser(id)),
    },
    requirements: {
      list: (q?: unknown) => wrap(() => rig.requirements.list(q)),
      count: () => wrap(() => rig.requirements.count()),
      relatedCounts: (id: string) => wrap(() => rig.requirements.relatedCounts(id)),
      get: (id: string) => wrap(() => rig.requirements.get(id)),
      drafts: () => wrap(() => rig.requirements.drafts()),
      saveDraft: (x: unknown) => wrap(() => rig.requirements.saveDraft(saveDraftSchema.parse(x))),
      discardDraft: (id: string) => wrap(() => (rig.requirements.discardDraft(id), null)),
      saveChanges: (x: unknown) => wrap(() => rig.requirements.saveChanges(saveChangesSchemaForIpc.parse(x))),
      moveStage: (x: unknown) => wrap(() => rig.requirements.moveStage(moveStageSchema.parse(x))),
      softDelete: (id: string) => wrap(() => (rig.requirements.softDelete(id), null)),
      restore: (id: string) => wrap(() => rig.requirements.restore(id)),
      listDeleted: () => wrap(() => rig.requirements.listDeleted()),
      purgeExpired: () => wrap(() => rig.requirements.purgeExpired()),
      duplicates: (contact: string, exceptId?: string) =>
        wrap(() => rig.requirements.duplicates(contact, exceptId)),
      followUpCounts: () => wrap(() => rig.requirements.followUpCounts()),
      recentImports: () => wrap(() => rig.requirements.recentImports()),
      undoImport: (importId: string) => wrap(() => rig.requirements.undoImport(importId)),
      openWhatsApp: (id: string) => wrap(() => (whatsApp.push(rig.requirements.whatsAppUrl(id)), null)),
    },
    matches: {
      view: (id: string) => wrap(() => rig.matches.view({ requirementId: id })),
      check: (id: string) => wrap(() => rig.matches.check({ requirementId: id })),
      summary: (id: string) => wrap(() => rig.matches.summary({ requirementId: id })),
      markWrong: (x: unknown) => wrap(() => rig.matches.markWrong(markWrongSchema.parse(x))),
      showHidden: (id: string) => wrap(() => rig.matches.showHidden({ requirementId: id })),
      planSiteVisit: (x: unknown) => wrap(() => rig.matches.planSiteVisit(planVisitSchema.parse(x))),
      // The real app opens the file in its own program. The tests only record which property was asked for.
      openFile: (id: string) =>
        wrap(() => (rig.matches.fileToOpen({ propertyId: id }), (opened.push(id), null))),
    },
    callNotes: {
      list: (id: string) => wrap(() => rig.callNotes.list(id)),
      add: (x: unknown) => wrap(() => rig.callNotes.add(addNoteSchema.parse(x))),
      update: (x: unknown) => wrap(() => rig.callNotes.update(updateNoteSchema.parse(x))),
      remove: (id: string) => wrap(() => (rig.callNotes.remove(id), null)),
    },
    attachments: {
      choose: () => wrap(() => (files.attachment ? rig.attachments.keep(files.attachment) : null)),
      open: (x: unknown) => wrap(async () => (opened.push(await rig.attachments.pathToOpen(x)), null)),
    },
    photos: {
      list: (id: string) => wrap(() => rig.photos.list(id)),
      choose: (id: string) => wrap(() => (files.photos ? rig.photos.add(id, files.photos.splice(0)) : null)),
      addDropped: (id: string, list: IncomingFile[]) => wrap(() => rig.photos.add(id, list)),
      chooseStaged: (room: number) =>
        wrap(() => (files.photos ? rig.photos.stage(files.photos.splice(0), room) : null)),
      stageDropped: (list: IncomingFile[], room: number) => wrap(() => rig.photos.stage(list, room)),
      discardStaged: (ids: string[]) => wrap(() => (rig.photos.discardStaged(ids), null)),
      attachStaged: (x: unknown) => wrap(() => rig.photos.attachStaged(attachStagedSchema.parse(x))),
      update: (x: unknown) => wrap(() => rig.photos.update(x)),
      remove: (id: string) => wrap(() => (rig.photos.remove(id), null)),
      chooseReplacement: (id: string) =>
        wrap(() => {
          const file = files.photos?.shift();
          return file ? rig.photos.replace(id, file) : null;
        }),
      replaceDropped: (id: string, file: IncomingFile) => wrap(() => rig.photos.replace(id, file)),
      reorder: (x: unknown) => wrap(() => rig.photos.reorder(reorderPhotosSchema.parse(x))),
      image: (id: string, kind: 'thumb' | 'view') => wrap(() => rig.photos.image(id, kind)),
      retry: () => wrap(() => (rig.photos.retry(), null)),
    },
    lists: {
      all: () => wrap(() => rig.lists.all()),
      options: (key: string) => wrap(() => rig.lists.options(key)),
      suggest: (x: { listKey: string; text: string; limit?: number }) =>
        wrap(() => rig.lists.suggest(x.listKey, x.text, x.limit)),
      adminOverview: () => wrap(() => rig.listsAdmin.overview()),
      adminOptions: (key: string) => wrap(() => rig.listsAdmin.options(key)),
      pending: (key: string) => wrap(() => rig.listsAdmin.pending(key)),
      createList: (x: unknown) => wrap(() => rig.listsAdmin.createList(createListSchema.parse(x))),
      renameList: (x: unknown) => wrap(() => rig.listsAdmin.renameList(renameListSchema.parse(x))),
      setAllowNew: (x: unknown) => wrap(() => rig.listsAdmin.setAllowNew(allowNewSchema.parse(x))),
      addOption: (x: unknown) => wrap(() => rig.listsAdmin.addOption(addOptionSchema.parse(x))),
      renameOption: (x: unknown) => wrap(() => rig.listsAdmin.renameOption(renameOptionSchema.parse(x))),
      reorder: (x: unknown) => wrap(() => rig.listsAdmin.reorder(reorderSchema.parse(x))),
      deleteOption: (x: unknown) => wrap(() => rig.listsAdmin.deleteOption(deleteOptionSchema.parse(x))),
      approvePending: (id: string) => wrap(() => rig.listsAdmin.approvePending(id)),
      mergePending: (x: unknown) => wrap(() => rig.listsAdmin.mergePending(mergePendingSchema.parse(x))),
    },
    forms: {
      get: (party: 'buyer' | 'seller' | 'builder') => wrap(() => rig.forms.get(party)),
      adminAll: () => wrap(() => rig.forms.adminAll()),
      saveDrafts: (definitions: unknown[]) => wrap(() => rig.forms.saveDrafts(definitions)),
      addField: (x: unknown) => wrap(() => rig.forms.addField(addFieldSchema.parse(x))),
      discardAll: () => wrap(() => rig.forms.discardAll()),
      publishAll: () => wrap(() => rig.forms.publishAll()),
    },
    excel: {
      chooseImport: () => wrap(async () => (files.import ? rig.excel.openImport(files.import) : null)),
      previewImport: (x: unknown) => wrap(() => rig.excel.preview(importRequestSchema.parse(x))),
      runImport: (x: unknown) => wrap(() => rig.excel.run(importRequestSchema.parse(x))),
      saveImportErrors: (importId: string) =>
        wrap(async () =>
          files.errors ? { count: await rig.excel.writeErrorList(importId, files.errors) } : null,
        ),
      cancelImport: (importId: string) => wrap(() => (rig.excel.cancel(importId), null)),
      exportList: (q?: unknown) =>
        wrap(async () =>
          files.export
            ? { count: await rig.excel.exportList(requirementQuerySchema.parse(q), files.export) }
            : null,
        ),
    },
    connection: {
      signIn: async () => wrap(() => setupStatus),
      cancelSignIn: async () => wrap(() => null),
      signOut: async () => wrap(() => setupStatus),
      signInOneDrive: async () => wrap(() => setupStatus),
      cancelOneDriveSignIn: async () => wrap(() => null),
      signOutOneDrive: async () => wrap(() => setupStatus),
      status: () =>
        wrap(() => ({
          stage: 'demo' as const,
          email: null,
          sheetUrl: null,
          message: null,
          demoAvailable: true,
        })),
      useGoogleDrive: async (x: { folderLink?: string }) =>
        (providerCalls.push(`googleDrive:${x.folderLink ?? ''}`), wrap(() => setupStatus)),
      useOneDrive: async (x: { workbookLink?: string }) =>
        (providerCalls.push(`oneDrive:${x.workbookLink ?? ''}`), wrap(() => setupStatus)),
      useGoogleSheet: async () => (providerCalls.push('googleSheet'), wrap(() => setupStatus)),
      onChanged: () => () => {},
    },
    files: {
      overview: () => wrap(() => rig.files.overview()),
      test: () => wrap(() => rig.files.test()),
    },
    index: {
      overview: () => wrap(() => rig.index.overview()),
      acceptConsent: () => wrap(() => rig.index.acceptConsent()),
      chooseFolder: () => wrap(async () => (files.folder ? rig.index.addFolder(files.folder) : null)),
      removeFolder: (id: string) => wrap(() => rig.index.removeFolder(id)),
      setPaused: (paused: boolean) => wrap(() => rig.index.setPaused(paused)),
      readAgain: () => wrap(() => rig.index.readAgain()),
      search: (input: { query: string; limit?: number }) => wrap(() => rig.index.search(input)),
      onProgress: () => () => {},
    },
    ask: {
      suggestions: () => wrap(() => rig.ask.suggestions()),
      find: (input: { question: string }) => wrap(() => rig.ask.find(input)),
      explain: (id: string) => wrap(() => rig.ask.explain(id)),
      cancel: () => wrap(() => (rig.ask.cancel(), null)),
      matchBuyers: (id: string) => wrap(() => rig.ask.matchBuyers(id)),
      openSource: (x: { answerId: string; sourceId: string }) => wrap(() => (rig.ask.fileToOpen(x), null)),
      saveExcel: (x: { answerId: string; headers: string[] }) =>
        wrap(async () =>
          files.export ? { count: await rig.ask.saveExcel(x.answerId, x.headers, files.export) } : null,
        ),
      status: () => wrap(() => rig.ask.status()),
      download: () => wrap(() => rig.ask.download()),
      openSite: () => wrap(() => null),
      onDownload: () => () => {},
    },
    sync: {
      status: () => wrap(() => rig.engine.status()),
      syncNow: () => wrap(() => rig.engine.syncNow()),
      conflicts: () => wrap(() => rig.engine.conflicts()),
      resolve: (x: { seq: number; resolution: Parameters<typeof rig.engine.resolveConflict>[1] }) =>
        wrap(() => rig.engine.resolveConflict(x.seq, x.resolution)),
      onStatus: () => () => {},
    },
  };
  (window as unknown as { api: unknown }).api = api as unknown as Api;
  return { api, openedMaps: opened, whatsApp, files, providerCalls };
}
