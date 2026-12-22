import { buildSampleData } from '../../shared/sampleData';
import type { MemoryAdapter } from '../storage/MemoryAdapter';

/** Loads the sample content into the demo shared database (30 requirements, lists, forms, users, notes). */
export async function seedDemo(adapter: MemoryAdapter): Promise<void> {
  const data = buildSampleData();
  await adapter.seed('users', data.users);
  await adapter.seed('lists', data.lists);
  await adapter.seed('listOptions', data.listOptions);
  await adapter.seed('formConfig', data.forms);
  await adapter.seed('requirements', data.requirements);
  await adapter.seed('callNotes', data.callNotes);
}
