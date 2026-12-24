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
  // Other computers, as in the design, so the Files and sync screen has something to show in demo mode.
  const hour = 60 * 60 * 1000;
  const ago = (ms: number): string => new Date(Date.now() - ms).toISOString();
  const sample = (
    id: string,
    name: string,
    userEmail: string,
    folders: string[],
    fileTypes: string[],
    fileCount: number,
    seen: number,
  ) =>
    adapter.heartbeat({
      id,
      name,
      userEmail,
      lastSeen: ago(seen),
      appVersion: '0.1.0',
      folders,
      fileTypes,
      fileCount,
    });
  await sample(
    'sample-arun',
    'Arun K’s PC',
    'arun@example.com',
    ['Desktop\\Land and builder lists'],
    ['XLSX', 'PDF'],
    468,
    3 * 60_000,
  );
  await sample(
    'sample-priya',
    'Priya S’s PC',
    'priya@example.com',
    ['Documents\\Customers'],
    ['XLSX', 'DOCX', 'MD'],
    312,
    2 * 60_000,
  );
  await sample(
    'sample-divya',
    'Divya M’s laptop',
    'divya@example.com',
    ['Documents\\Site visits'],
    ['PPTX', 'PDF'],
    83,
    30 * hour,
  );
}
