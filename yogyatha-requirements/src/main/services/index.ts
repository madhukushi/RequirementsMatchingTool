import { CallNotesService } from './CallNotesService';
import type { ServiceContext } from './context';
import { FormsService } from './FormsService';
import { ListsService } from './ListsService';
import { RequirementsService } from './RequirementsService';

export interface Services {
  requirements: RequirementsService;
  callNotes: CallNotesService;
  lists: ListsService;
  forms: FormsService;
}

export function createServices(ctx: ServiceContext): Services {
  const lists = new ListsService(ctx);
  return {
    requirements: new RequirementsService(ctx, lists),
    callNotes: new CallNotesService(ctx),
    lists,
    forms: new FormsService(ctx),
  };
}
