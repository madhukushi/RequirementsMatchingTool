/** IPC channel names, shared by main and preload so they cannot drift apart. */
export const channels = {
  appInfo: 'app:info',
  openMap: 'app:openMap',
  session: { current: 'session:current', users: 'session:users', switchDemoUser: 'session:switchDemoUser' },
  requirements: {
    list: 'requirements:list',
    count: 'requirements:count',
    relatedCounts: 'requirements:relatedCounts',
    get: 'requirements:get',
    drafts: 'requirements:drafts',
    saveDraft: 'requirements:saveDraft',
    discardDraft: 'requirements:discardDraft',
    saveChanges: 'requirements:saveChanges',
    softDelete: 'requirements:softDelete',
    restore: 'requirements:restore',
    listDeleted: 'requirements:listDeleted',
    purgeExpired: 'requirements:purgeExpired',
  },
  excel: {
    chooseImport: 'excel:chooseImport',
    previewImport: 'excel:previewImport',
    runImport: 'excel:runImport',
    saveImportErrors: 'excel:saveImportErrors',
    exportList: 'excel:exportList',
  },
  callNotes: {
    list: 'callNotes:list',
    add: 'callNotes:add',
    update: 'callNotes:update',
    remove: 'callNotes:remove',
  },
  lists: { all: 'lists:all', options: 'lists:options', suggest: 'lists:suggest' },
  forms: {
    get: 'forms:get',
    getAdmin: 'forms:getAdmin',
    saveDraft: 'forms:saveDraft',
    discardDraft: 'forms:discardDraft',
    publish: 'forms:publish',
  },
  sync: {
    status: 'sync:status',
    syncNow: 'sync:syncNow',
    conflicts: 'sync:conflicts',
    resolve: 'sync:resolve',
    /** Main to renderer: pushed whenever the sync state changes. */
    statusChanged: 'sync:statusChanged',
  },
} as const;
