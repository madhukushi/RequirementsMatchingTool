import { CallNotesService } from './CallNotesService';
import type { ServiceContext } from './context';
import { ExcelService } from './ExcelService';
import { FormsService } from './FormsService';
import { ListsService } from './ListsService';
import { RequirementsService } from './RequirementsService';

export interface Services {
  requirements: RequirementsService;
  callNotes: CallNotesService;
  lists: ListsService;
  forms: FormsService;
  excel: ExcelService;
}

export function createServices(ctx: ServiceContext): Services {
  const lists = new ListsService(ctx);
  const requirements = new RequirementsService(ctx, lists);
  return {
    requirements,
    callNotes: new CallNotesService(ctx),
    lists,
    forms: new FormsService(ctx),
    excel: new ExcelService(ctx, requirements, lists),
  };
}
