import { ulid } from 'ulid';
import { buildFormRecords, buildListRecords } from '../../shared/seedRecords';
import type { UserRecord } from '../../shared/types';
import type { StorageAdapter } from '../storage/StorageAdapter';

const nameFromEmail = (email: string): string =>
  (email.split('@')[0] ?? 'Admin')
    .split(/[._-]+/)
    .filter(Boolean)
    .map((word) => word[0]?.toUpperCase() + word.slice(1))
    .join(' ') || 'Admin';

/** Adds the initial admin, forms, lists and options to a newly created shared store. */
export async function initializeSharedStore(
  adapter: StorageAdapter,
  email: string,
  now = new Date(),
): Promise<void> {
  const timestamp = now.toISOString();
  const adminId = ulid();
  const stamp = { now: timestamp, by: adminId };
  const admin: Omit<UserRecord, 'version'> = {
    id: adminId,
    createdAt: timestamp,
    updatedAt: timestamp,
    updatedBy: adminId,
    name: nameFromEmail(email),
    team: 'Management',
    role: 'admin',
    email,
    active: true,
  };
  await adapter.create('users', admin);
  const { lists, options } = buildListRecords(() => ulid(), stamp);
  await adapter.createMany('lists', lists);
  await adapter.createMany('listOptions', options);
  await adapter.createMany('formConfig', buildFormRecords(() => ulid(), stamp));
}
