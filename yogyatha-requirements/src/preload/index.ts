import { contextBridge, ipcRenderer } from 'electron';
import type { Api } from '../shared/ipc';
import { channels as c } from '../shared/channels';

const call = (channel: string, arg?: unknown) => ipcRenderer.invoke(channel, arg);

// The only bridge between the renderer and the main process. Every call is validated again in the main process.
const api: Api = {
  app: { info: () => call(c.appInfo), openMap: (text) => call(c.openMap, text) },
  session: {
    current: () => call(c.session.current),
    users: () => call(c.session.users),
    switchDemoUser: (userId) => call(c.session.switchDemoUser, userId),
  },
  requirements: {
    list: (query) => call(c.requirements.list, query),
    count: () => call(c.requirements.count),
    relatedCounts: (id) => call(c.requirements.relatedCounts, id),
    get: (id) => call(c.requirements.get, id),
    drafts: () => call(c.requirements.drafts),
    saveDraft: (input) => call(c.requirements.saveDraft, input),
    discardDraft: (id) => call(c.requirements.discardDraft, id),
    saveChanges: (input) => call(c.requirements.saveChanges, input),
    moveStage: (input) => call(c.requirements.moveStage, input),
    softDelete: (id) => call(c.requirements.softDelete, id),
    restore: (id) => call(c.requirements.restore, id),
    listDeleted: () => call(c.requirements.listDeleted),
    purgeExpired: () => call(c.requirements.purgeExpired),
    duplicates: (contact, exceptId) => call(c.requirements.duplicates, { contact, exceptId }),
    followUpCounts: () => call(c.requirements.followUpCounts),
    recentImports: () => call(c.requirements.recentImports),
    undoImport: (importId) => call(c.requirements.undoImport, importId),
    openWhatsApp: (id) => call(c.requirements.openWhatsApp, id),
  },
  matches: {
    view: (requirementId) => call(c.matches.view, requirementId),
    check: (requirementId) => call(c.matches.check, requirementId),
    summary: (requirementId) => call(c.matches.summary, requirementId),
    markWrong: (input) => call(c.matches.markWrong, input),
    showHidden: (requirementId) => call(c.matches.showHidden, requirementId),
    planSiteVisit: (input) => call(c.matches.planSiteVisit, input),
    openFile: (propertyId) => call(c.matches.openFile, propertyId),
  },
  excel: {
    chooseImport: () => call(c.excel.chooseImport),
    previewImport: (input) => call(c.excel.previewImport, input),
    runImport: (input) => call(c.excel.runImport, input),
    saveImportErrors: (importId) => call(c.excel.saveImportErrors, importId),
    exportList: (query) => call(c.excel.exportList, query),
    cancelImport: (importId) => call(c.excel.cancelImport, importId),
  },
  callNotes: {
    list: (requirementId) => call(c.callNotes.list, requirementId),
    add: (input) => call(c.callNotes.add, input),
    update: (input) => call(c.callNotes.update, input),
    remove: (id) => call(c.callNotes.remove, id),
  },
  photos: {
    list: (requirementId) => call(c.photos.list, requirementId),
    choose: (requirementId) => call(c.photos.choose, requirementId),
    addDropped: (requirementId, files) => call(c.photos.addDropped, { requirementId, files }),
    chooseStaged: (room) => call(c.photos.chooseStaged, room),
    stageDropped: (files, room) => call(c.photos.stageDropped, { files, room }),
    discardStaged: (ids) => call(c.photos.discardStaged, ids),
    attachStaged: (input) => call(c.photos.attachStaged, input),
    update: (input) => call(c.photos.update, input),
    remove: (id) => call(c.photos.remove, id),
    chooseReplacement: (id) => call(c.photos.chooseReplacement, id),
    replaceDropped: (id, file) => call(c.photos.replaceDropped, { id, file }),
    reorder: (input) => call(c.photos.reorder, input),
    image: (id, kind) => call(c.photos.image, { id, kind }),
    retry: () => call(c.photos.retry),
  },
  lists: {
    all: () => call(c.lists.all),
    options: (listKey) => call(c.lists.options, listKey),
    suggest: (input) => call(c.lists.suggest, input),
    adminOverview: () => call(c.lists.adminOverview),
    adminOptions: (listKey) => call(c.lists.adminOptions, listKey),
    pending: (listKey) => call(c.lists.pending, listKey),
    createList: (input) => call(c.lists.createList, input),
    renameList: (input) => call(c.lists.renameList, input),
    setAllowNew: (input) => call(c.lists.setAllowNew, input),
    addOption: (input) => call(c.lists.addOption, input),
    renameOption: (input) => call(c.lists.renameOption, input),
    reorder: (input) => call(c.lists.reorder, input),
    deleteOption: (input) => call(c.lists.deleteOption, input),
    approvePending: (id) => call(c.lists.approvePending, id),
    mergePending: (input) => call(c.lists.mergePending, input),
  },
  forms: {
    get: (party) => call(c.forms.get, party),
    getAdmin: (party) => call(c.forms.getAdmin, party),
    saveDraft: (input) => call(c.forms.saveDraft, input),
    discardDraft: (party) => call(c.forms.discardDraft, party),
    publish: (party) => call(c.forms.publish, party),
    adminAll: () => call(c.forms.adminAll),
    saveDrafts: (definitions) => call(c.forms.saveDrafts, { definitions }),
    addField: (input) => call(c.forms.addField, input),
    discardAll: () => call(c.forms.discardAll),
    publishAll: () => call(c.forms.publishAll),
  },
  connection: {
    status: () => call(c.connection.status),
    signIn: () => call(c.connection.signIn),
    cancelSignIn: () => call(c.connection.cancelSignIn),
    signOut: () => call(c.connection.signOut),
    signInOneDrive: () => call(c.connection.signInOneDrive),
    cancelOneDriveSignIn: () => call(c.connection.cancelOneDriveSignIn),
    signOutOneDrive: () => call(c.connection.signOutOneDrive),
    createSheet: (input) => call(c.connection.createSheet, input),
    connectSheet: (input) => call(c.connection.connectSheet, input),
    useGoogleDrive: (input) => call(c.connection.useGoogleDrive, input),
    useOneDrive: (input) => call(c.connection.useOneDrive, input),
    useGoogleSheet: () => call(c.connection.useGoogleSheet),
    forgetSheet: () => call(c.connection.forgetSheet),
    retry: () => call(c.connection.retry),
    useGoogle: () => call(c.connection.useGoogle),
    onChanged: (callback) => {
      const listener = (_event: unknown, status: Parameters<typeof callback>[0]) => callback(status);
      ipcRenderer.on(c.connection.changed, listener);
      return () => ipcRenderer.removeListener(c.connection.changed, listener);
    },
  },
  files: {
    overview: () => call(c.files.overview),
    test: () => call(c.files.test),
  },
  index: {
    overview: () => call(c.index.overview),
    acceptConsent: () => call(c.index.acceptConsent),
    chooseFolder: () => call(c.index.chooseFolder),
    removeFolder: (id) => call(c.index.removeFolder, id),
    setPaused: (paused) => call(c.index.setPaused, paused),
    readAgain: () => call(c.index.readAgain),
    search: (input) => call(c.index.search, input),
    onProgress: (callback) => {
      const listener = (_event: unknown, progress: Parameters<typeof callback>[0]) => callback(progress);
      ipcRenderer.on(c.index.progressChanged, listener);
      return () => ipcRenderer.removeListener(c.index.progressChanged, listener);
    },
  },
  attachments: {
    choose: () => call(c.attachments.choose),
    open: (input) => call(c.attachments.open, input),
  },
  ask: {
    suggestions: () => call(c.ask.suggestions),
    find: (input) => call(c.ask.find, input),
    explain: (id) => call(c.ask.explain, id),
    cancel: () => call(c.ask.cancel),
    matchBuyers: (id) => call(c.ask.matchBuyers, id),
    openSource: (input) => call(c.ask.openSource, input),
    saveExcel: (input) => call(c.ask.saveExcel, input),
    status: () => call(c.ask.status),
    download: () => call(c.ask.download),
    openSite: () => call(c.ask.openSite),
    onDownload: (callback) => {
      const listener = (_event: unknown, download: Parameters<typeof callback>[0]) => callback(download);
      ipcRenderer.on(c.ask.downloadChanged, listener);
      return () => ipcRenderer.removeListener(c.ask.downloadChanged, listener);
    },
  },
  sync: {
    status: () => call(c.sync.status),
    syncNow: () => call(c.sync.syncNow),
    conflicts: () => call(c.sync.conflicts),
    resolve: (input) => call(c.sync.resolve, input),
    onStatus: (callback) => {
      const listener = (_event: unknown, status: Parameters<typeof callback>[0]) => callback(status);
      ipcRenderer.on(c.sync.statusChanged, listener);
      return () => ipcRenderer.removeListener(c.sync.statusChanged, listener);
    },
  },
};

contextBridge.exposeInMainWorld('api', api);
