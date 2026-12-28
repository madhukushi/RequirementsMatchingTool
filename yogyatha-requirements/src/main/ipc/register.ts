import { shell } from 'electron';
import { z } from 'zod';
import { partySchema, formDefinitionSchema } from '../../shared/schemas';
import { channels } from '../../shared/channels';
import { addNoteSchema, updateNoteSchema } from '../services/CallNotesService';
import { addFieldSchema } from '../services/FormsService';
import { ServiceError } from '../services/errors';
import { markWrongSchema, planVisitSchema } from '../services/MatchService';
import {
  addOptionSchema,
  allowNewSchema,
  createListSchema,
  deleteOptionSchema,
  mergePendingSchema,
  renameListSchema,
  renameOptionSchema,
  reorderSchema,
} from '../services/ListsAdminService';
import {
  moveStageSchema,
  requirementQuerySchema,
  saveChangesSchemaForIpc,
  saveDraftSchema,
} from '../services/RequirementsService';
import type { Services } from '../services';
import type { SessionService } from '../services/SessionService';
import type { SyncEngine } from '../storage/SyncEngine';
import { registerAskHandlers } from './ask';
import { registerAttachmentHandlers } from './attachments';
import { registerExcelHandlers } from './excel';
import { registerIndexHandlers } from './index';
import { registerPhotoHandlers } from './photos';
import { handle } from './handle';

const id = z.string().min(1);
const none = z.undefined();
const duplicatesArgs = z.object({ contact: z.string().max(40), exceptId: z.string().optional() });

interface Deps {
  services: Services;
  session: SessionService;
  engine: SyncEngine;
}

/** All handlers except app info. One call per area keeps each file small. */
export function registerHandlers({ services, session, engine }: Deps): void {
  const c = channels;

  handle(c.session.current, none, () => session.current());
  handle(c.session.users, none, () => session.users());
  handle(c.session.switchDemoUser, id, (userId) => session.switchDemoUser(userId));

  const r = services.requirements;
  handle(c.requirements.list, requirementQuerySchema, (q) => r.list(q));
  handle(c.requirements.count, none, () => r.count());
  handle(c.requirements.relatedCounts, id, (x) => r.relatedCounts(x));
  handle(c.requirements.get, id, (x) => r.get(x));
  handle(c.requirements.drafts, none, () => r.drafts());
  handle(c.requirements.saveDraft, saveDraftSchema, (x) => r.saveDraft(x));
  handle(c.requirements.discardDraft, id, (x) => (r.discardDraft(x), null));
  handle(c.requirements.saveChanges, saveChangesSchemaForIpc, (x) => r.saveChanges(x));
  handle(c.requirements.moveStage, moveStageSchema, (x) => r.moveStage(x));
  handle(c.requirements.softDelete, id, (x) => (r.softDelete(x), null));
  handle(c.requirements.restore, id, (x) => r.restore(x));
  handle(c.requirements.listDeleted, none, () => r.listDeleted());
  handle(c.requirements.purgeExpired, none, () => r.purgeExpired());
  handle(c.requirements.duplicates, duplicatesArgs, (x) => r.duplicates(x.contact, x.exceptId));
  handle(c.requirements.followUpCounts, none, () => r.followUpCounts());
  handle(c.requirements.recentImports, none, () => r.recentImports());
  handle(c.requirements.undoImport, id, (x) => r.undoImport(x));
  handle(c.requirements.openWhatsApp, id, async (x) => {
    // The address is built here from the record, so the window never supplies a link to open.
    await shell.openExternal(r.whatsAppUrl(x));
    return null;
  });

  const m = services.matches;
  handle(c.matches.view, id, (x) => m.view({ requirementId: x }));
  handle(c.matches.check, id, (x) => m.check({ requirementId: x }));
  handle(c.matches.summary, id, (x) => m.summary({ requirementId: x }));
  handle(c.matches.markWrong, markWrongSchema, (x) => m.markWrong(x));
  handle(c.matches.showHidden, id, (x) => m.showHidden({ requirementId: x }));
  handle(c.matches.planSiteVisit, planVisitSchema, (x) => m.planSiteVisit(x));
  handle(c.matches.openFile, id, async (x) => {
    // The path comes from the saved property row, so the window never supplies a file to open.
    const error = await shell.openPath(m.fileToOpen({ propertyId: x }));
    if (error) throw new ServiceError('NOT_FOUND', 'The file could not be opened.');
    return null;
  });

  registerExcelHandlers(services.excel);
  registerPhotoHandlers(services.photos);
  registerAttachmentHandlers(services.attachments);
  registerIndexHandlers(services.index);
  registerAskHandlers(services.ask);

  const n = services.callNotes;
  handle(c.callNotes.list, id, (x) => n.list(x));
  handle(c.callNotes.add, addNoteSchema, (x) => n.add(x));
  handle(c.callNotes.update, updateNoteSchema, (x) => n.update(x));
  handle(c.callNotes.remove, id, (x) => (n.remove(x), null));

  const l = services.lists;
  handle(c.lists.all, none, () => l.all());
  handle(c.lists.options, id, (x) => l.options(x));
  handle(
    c.lists.suggest,
    z.object({ listKey: id, text: z.string().max(200), limit: z.number().int().min(1).max(20).optional() }),
    (x) => l.suggest(x.listKey, x.text, x.limit),
  );

  const la = services.listsAdmin;
  handle(c.lists.adminOverview, none, () => la.overview());
  handle(c.lists.adminOptions, id, (x) => la.options(x));
  handle(c.lists.pending, id, (x) => la.pending(x));
  handle(c.lists.createList, createListSchema, (x) => la.createList(x));
  handle(c.lists.renameList, renameListSchema, (x) => la.renameList(x));
  handle(c.lists.setAllowNew, allowNewSchema, (x) => la.setAllowNew(x));
  handle(c.lists.addOption, addOptionSchema, (x) => la.addOption(x));
  handle(c.lists.renameOption, renameOptionSchema, (x) => la.renameOption(x));
  handle(c.lists.reorder, reorderSchema, (x) => la.reorder(x));
  handle(c.lists.deleteOption, deleteOptionSchema, (x) => la.deleteOption(x));
  handle(c.lists.approvePending, id, (x) => la.approvePending(x));
  handle(c.lists.mergePending, mergePendingSchema, (x) => la.mergePending(x));

  const f = services.forms;
  handle(c.forms.get, partySchema, (p) => f.get(p));
  handle(c.forms.getAdmin, partySchema, (p) => f.getAdmin(p));
  handle(c.forms.saveDraft, z.object({ party: partySchema, definition: formDefinitionSchema }), (x) =>
    f.saveDraft(x.party, x.definition),
  );
  handle(c.forms.discardDraft, partySchema, (p) => f.discardDraft(p));
  handle(c.forms.publish, partySchema, (p) => f.publish(p));
  handle(c.forms.adminAll, none, () => f.adminAll());
  handle(c.forms.saveDrafts, z.object({ definitions: z.array(formDefinitionSchema).min(1).max(3) }), (x) =>
    f.saveDrafts(x.definitions),
  );
  handle(c.forms.addField, addFieldSchema, (x) => f.addField(x));
  handle(c.forms.discardAll, none, () => f.discardAll());
  handle(c.forms.publishAll, none, () => f.publishAll());

  handle(c.files.overview, none, () => services.files.overview());
  handle(c.files.test, none, () => services.files.test());

  handle(c.sync.status, none, () => engine.status());
  handle(c.sync.syncNow, none, () => {
    session.requireUser();
    return engine.syncNow();
  });
  handle(c.sync.conflicts, none, () => {
    session.requireUser();
    return engine.conflicts();
  });
  handle(
    c.sync.resolve,
    z.object({
      seq: z.number().int(),
      resolution: z.discriminatedUnion('choice', [
        z.object({ choice: z.literal('mine') }),
        z.object({ choice: z.literal('theirs') }),
        z.object({ choice: z.literal('merge'), merged: z.record(z.string(), z.unknown()) }),
      ]),
    }),
    (x) => {
      session.requireUser();
      return engine.resolveConflict(x.seq, x.resolution);
    },
  );
}
