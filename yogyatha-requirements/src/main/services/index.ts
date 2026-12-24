import { CallNotesService } from './CallNotesService';
import type { ServiceContext } from './context';
import { ExcelService } from './ExcelService';
import { FilesService } from './FilesService';
import { FormsService } from './FormsService';
import { ListsAdminService } from './ListsAdminService';
import { ListsService } from './ListsService';
import { RequirementsService } from './RequirementsService';

export interface Services {
  requirements: RequirementsService;
  callNotes: CallNotesService;
  lists: ListsService;
  listsAdmin: ListsAdminService;
  forms: FormsService;
  excel: ExcelService;
  files: FilesService;
}

export function createServices(ctx: ServiceContext): Services {
  const lists = new ListsService(ctx);
  const requirements = new RequirementsService(ctx, lists);
  return {
    requirements,
    callNotes: new CallNotesService(ctx),
    lists,
    listsAdmin: new ListsAdminService(ctx),
    forms: new FormsService(ctx),
    excel: new ExcelService(ctx, requirements, lists),
    files: new FilesService(ctx),
  };
}
