import { defaultForms } from './defaultForms';
import { defaultLists } from './defaultLists';
import type { FormConfigRecord, ListOptionRecord, ListRecord, Party } from './types';

type Stamp = { now: string; by: string };

/** Records for the built-in lists. Used by demo mode and by the first-run wizard (phase 10). */
export function buildListRecords(makeId: (kind: 'list' | 'option') => string, { now, by }: Stamp) {
  const lists: ListRecord[] = [];
  const options: ListOptionRecord[] = [];
  for (const def of defaultLists) {
    lists.push({
      id: makeId('list'),
      version: 1,
      createdAt: now,
      updatedAt: now,
      updatedBy: by,
      key: def.key,
      name: def.name,
      allowNew: def.allowNew,
      mode: def.mode,
    });
    def.options.forEach((o, position) => {
      options.push({
        id: makeId('option'),
        version: 1,
        createdAt: now,
        updatedAt: now,
        updatedBy: by,
        listKey: def.key,
        label: o.label,
        value: o.value,
        position,
        status: 'active',
        aliases: o.aliases ?? [],
        meta: o.meta ?? {},
      });
    });
  }
  return { lists, options };
}

export function buildFormRecords(makeId: () => string, { now, by }: Stamp): FormConfigRecord[] {
  return (['buyer', 'seller', 'builder'] as Party[]).map((party) => ({
    id: makeId(),
    version: 1,
    createdAt: now,
    updatedAt: now,
    updatedBy: by,
    party,
    published: structuredClone(defaultForms[party]),
    draft: null,
    publishedAt: now,
    publishedBy: by,
  }));
}
