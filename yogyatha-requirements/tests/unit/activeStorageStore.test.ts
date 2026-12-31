import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { ActiveStorageStore } from '../../src/main/storage/ActiveStorageStore';

describe('ActiveStorageStore', () => {
  let directory: string;

  afterEach(() => {
    if (directory) rmSync(directory, { recursive: true, force: true });
  });

  it('keeps each provider connection and can switch the active one after restarting', () => {
    directory = mkdtempSync(join(tmpdir(), 'yogyatha-storage-'));
    const file = join(directory, 'storage.json');
    const store = new ActiveStorageStore(file);
    const sheet = { kind: 'googleSheet' as const, targetId: 'sheet-id', email: 'team@example.com' };
    const drive = {
      kind: 'googleDrive' as const,
      targetId: 'folder-id',
      sharedUrl: 'https://drive.google.com/drive/folders/folder-id',
      email: 'team@example.com',
    };
    const oneDrive = {
      kind: 'oneDrive' as const,
      targetId: 'workbook-id',
      driveId: 'drive-id',
      email: 'team@example.com',
    };

    store.activate(sheet);
    store.activate(drive);
    store.activate(oneDrive);

    const reopened = new ActiveStorageStore(file);
    expect(reopened.loadActive()).toEqual(oneDrive);
    expect(reopened.get('googleSheet')).toEqual(sheet);
    expect(reopened.get('oneDrive')).toEqual(oneDrive);
    reopened.select('googleSheet');
    expect(reopened.loadActive()).toEqual(sheet);
  });

  it('treats malformed settings as unconfigured', () => {
    directory = mkdtempSync(join(tmpdir(), 'yogyatha-storage-'));
    const file = join(directory, 'storage.json');
    writeFileSync(file, '{');
    expect(new ActiveStorageStore(file).loadActive()).toBeNull();
  });
});
