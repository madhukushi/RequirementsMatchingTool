// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FilesSyncScreen } from '../../src/renderer/screens/files-sync/FilesSyncScreen';
import { installFakeApi } from './fakeApi';
import { makeBackendRig } from './helpers';
import { writeXlsx } from './helpers/fileFixtures';

const dirs: string[] = [];
afterEach(() => {
  cleanup();
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

async function sampleFolder(): Promise<string> {
  const root = mkdtempSync(join(tmpdir(), 'yogyatha-svc-'));
  dirs.push(root);
  const folder = join(root, 'Properties');
  mkdirSync(folder);
  writeFileSync(
    join(folder, 'notes.md'),
    '# Sholinganallur plots\n\nLand near Sholinganallur, 4 grounds, call 98400 00112 for the owner.\n',
  );
  await writeXlsx(join(folder, 'Plots.xlsx'), {
    Plots: [
      ['Project', 'Plot', 'Price (lakh)', 'Sq ft', 'Location', 'Facing'],
      ['Green Acres', 'P-12', 220, 2400, 'Sholinganallur', 'East'],
    ],
  });
  return folder;
}

describe('IndexService', () => {
  it('lets only an admin choose folders, and only after the message about what AI reads is accepted', async () => {
    const staff = await makeBackendRig('u-priya');
    const folder = await sampleFolder();
    await expect(staff.index.addFolder(folder)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(() => staff.index.acceptConsent()).toThrow();

    const admin = await makeBackendRig('u-admin');
    await expect(admin.index.addFolder(folder)).rejects.toMatchObject({ code: 'VALIDATION' });
    expect(admin.index.acceptConsent().consented).toBe(true);
    const overview = await admin.index.addFolder(folder);
    expect(overview.folders).toHaveLength(1);
    expect(overview.folders[0]?.path).toBe(folder);
  });

  it('reads the folder, shows progress, and finds the answer to a keyword search with the file as its source', async () => {
    const rig = await makeBackendRig('u-admin');
    const folder = await sampleFolder();
    rig.index.acceptConsent();
    await rig.index.addFolder(folder);
    await rig.indexer.idle();

    const overview = rig.index.overview();
    expect(overview.progress).toMatchObject({ state: 'idle', indexed: 2, waiting: 0 });
    expect(overview.fileCount).toBe(2);
    expect(overview.fileTypes.sort()).toEqual(['MD', 'XLSX']);

    const hits = rig.index.search({ query: 'land near Sholinganallur' });
    expect(hits.length).toBeGreaterThan(0);
    expect(hits.map((h) => h.fileName).sort()).toEqual(['Plots.xlsx', 'notes.md']);
    expect(hits[0]).toMatchObject({ computerName: 'test-pc' });
    // Phone numbers are removed before anything is kept for search.
    expect(JSON.stringify(rig.index.search({ query: 'owner' }))).not.toContain('98400');
    // The path on disk never goes to the window.
    expect(JSON.stringify(hits)).not.toContain(folder);
  });

  it('fills the properties table from the spreadsheet rows it finds', async () => {
    const rig = await makeBackendRig('u-admin');
    rig.index.acceptConsent();
    await rig.index.addFolder(await sampleFolder());
    await rig.indexer.idle();
    const rows = rig.cache.listProperties();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ propertyType: 'land', locationText: 'Sholinganallur' });
  });

  it('refuses a folder that is already included, and a folder that does not exist', async () => {
    const rig = await makeBackendRig('u-admin');
    const folder = await sampleFolder();
    rig.index.acceptConsent();
    await rig.index.addFolder(folder);
    await expect(rig.index.addFolder(join(folder, 'inner'))).rejects.toMatchObject({ code: 'VALIDATION' });
    await expect(rig.index.addFolder(folder)).rejects.toMatchObject({ code: 'VALIDATION' });
  });

  it('removes a folder and its files leave the search', async () => {
    const rig = await makeBackendRig('u-admin');
    rig.index.acceptConsent();
    const added = await rig.index.addFolder(await sampleFolder());
    await rig.indexer.idle();
    const id = added.folders[0]?.id as string;
    const after = await rig.index.removeFolder(id);
    await rig.indexer.idle();
    expect(after.folders).toHaveLength(0);
    expect(rig.index.search({ query: 'Sholinganallur' })).toHaveLength(0);
    await expect(rig.index.removeFolder(id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('pauses and continues reading', async () => {
    const rig = await makeBackendRig('u-admin');
    rig.index.acceptConsent();
    rig.index.setPaused(true);
    await rig.index.addFolder(await sampleFolder());
    await rig.indexer.idle();
    expect(rig.index.overview().progress).toMatchObject({ state: 'paused', indexed: 0 });
    rig.index.setPaused(false);
    await rig.indexer.idle();
    expect(rig.index.overview().progress.indexed).toBe(2);
  });

  it('asks for something to look for instead of searching nothing', async () => {
    const rig = await makeBackendRig('u-priya');
    expect(() => rig.index.search({ query: 'x'.repeat(600) })).toThrow();
    expect(rig.index.search({ query: '   ' })).toEqual([]);
  });
});

describe('Files and sync: Change folders', () => {
  it('is offered to an admin on this computer only, with the consent message first', async () => {
    const rig = await makeBackendRig('u-admin');
    installFakeApi(rig);
    render(<FilesSyncScreen isAdmin />);
    const buttons = await screen.findAllByRole('button', { name: 'Change folders' });
    expect(buttons).toHaveLength(1);
    fireEvent.click(buttons[0] as HTMLElement);
    expect(await screen.findByRole('heading', { name: 'Before AI reads your files' })).toBeTruthy();
    expect(screen.getByText(/on this computer only/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'I understand, continue' }));
    expect(await screen.findByRole('heading', { name: 'Folders AI can read' })).toBeTruthy();
    expect(screen.getByText('No folders chosen yet.')).toBeTruthy();
  });

  it('is not offered to staff', async () => {
    const rig = await makeBackendRig('u-priya');
    installFakeApi(rig);
    render(<FilesSyncScreen isAdmin={false} />);
    await screen.findByText(/in total/);
    expect(screen.queryByRole('button', { name: 'Change folders' })).toBeNull();
  });

  it('adds a folder, shows what was read, and removes it again', async () => {
    const rig = await makeBackendRig('u-admin');
    const fake = installFakeApi(rig);
    fake.files.folder = await sampleFolder();
    render(<FilesSyncScreen isAdmin />);
    fireEvent.click(await screen.findByRole('button', { name: 'Change folders' }));
    fireEvent.click(await screen.findByRole('button', { name: 'I understand, continue' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Add folder' }));
    const list = await screen.findByRole('list', { name: 'Folders AI can read' });
    expect(within(list).getByText(fake.files.folder)).toBeTruthy();
    await rig.indexer.idle();
    fireEvent.click(await screen.findByRole('button', { name: 'Read again' }));
    await rig.indexer.idle();
    // The table behind shows this computer's real folder and count once the window closes.
    fireEvent.click(screen.getAllByRole('button', { name: 'Close' }).at(-1) as HTMLElement);
    await waitFor(() => expect(screen.getAllByText(/Properties/).length).toBeGreaterThan(0));
    fireEvent.click(await screen.findByRole('button', { name: 'Change folders' }));
    fireEvent.click(await screen.findByRole('button', { name: `Remove ${fake.files.folder}` }));
    await waitFor(() => expect(screen.getByText('No folders chosen yet.')).toBeTruthy());
  });
});
