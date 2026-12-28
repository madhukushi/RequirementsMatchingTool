import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { plainImageTools } from '../photos/ImageTools';
import { PhotoStore } from '../photos/PhotoStore';
import { AttachmentStore } from '../attachments/AttachmentStore';
import { AskService } from './AskService';
import { AttachmentsService } from './AttachmentsService';
import { CallNotesService } from './CallNotesService';
import type { ServiceContext } from './context';
import { ExcelService } from './ExcelService';
import { FilesService } from './FilesService';
import { FormsService } from './FormsService';
import { ListsAdminService } from './ListsAdminService';
import { IndexService } from './IndexService';
import { ListsService } from './ListsService';
import { MatchService } from './MatchService';
import { PhotosService } from './PhotosService';
import { RequirementsService } from './RequirementsService';

export interface Services {
  requirements: RequirementsService;
  callNotes: CallNotesService;
  lists: ListsService;
  listsAdmin: ListsAdminService;
  forms: FormsService;
  excel: ExcelService;
  files: FilesService;
  photos: PhotosService;
  attachments: AttachmentsService;
  matches: MatchService;
  index: IndexService;
  ask: AskService;
}

export function createServices(ctx: ServiceContext): Services {
  const lists = new ListsService(ctx);
  const requirements = new RequirementsService(ctx, lists);
  // The app always supplies its own folder. The scratch folder is for tests that do not care about photos.
  const files = ctx.photos ?? {
    store: new PhotoStore(mkdtempSync(join(tmpdir(), 'yogyatha-photos-'))),
    images: plainImageTools,
    failures: new Map<string, string>(),
  };
  const photos = new PhotosService(ctx, files.store, files.images, files.failures);
  const attachments = new AttachmentsService(
    ctx,
    ctx.attachments ?? new AttachmentStore(mkdtempSync(join(tmpdir(), 'yogyatha-files-'))),
  );
  const callNotes = new CallNotesService(ctx);
  try {
    photos.sweep();
    attachments.sweep();
  } catch {
    // Cleaning up is never worth stopping the app for.
  }
  const matches = new MatchService(ctx, lists, requirements, callNotes);
  return {
    requirements,
    callNotes,
    lists,
    listsAdmin: new ListsAdminService(ctx),
    forms: new FormsService(ctx),
    excel: new ExcelService(ctx, requirements, lists),
    files: new FilesService(ctx),
    photos,
    attachments,
    matches,
    index: new IndexService(ctx),
    ask: new AskService(ctx, lists, matches),
  };
}
