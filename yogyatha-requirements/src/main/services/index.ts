import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { plainImageTools } from '../photos/ImageTools';
import { PhotoStore } from '../photos/PhotoStore';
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
  matches: MatchService;
  index: IndexService;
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
  const callNotes = new CallNotesService(ctx);
  try {
    photos.sweep();
  } catch {
    // Cleaning up is never worth stopping the app for.
  }
  return {
    requirements,
    callNotes,
    lists,
    listsAdmin: new ListsAdminService(ctx),
    forms: new FormsService(ctx),
    excel: new ExcelService(ctx, requirements, lists),
    files: new FilesService(ctx),
    photos,
    matches: new MatchService(ctx, lists, requirements, callNotes),
    index: new IndexService(ctx),
  };
}
