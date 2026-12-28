import { existsSync, readFileSync, statSync, utimesSync } from 'node:fs';
import { basename, join } from 'node:path';
import { attachmentTypeOf, type FileValue } from '../../src/shared/attachments';
import { safeFileName } from '../../src/main/attachments/AttachmentStore';
import { diffRecords, showValue } from '../../src/renderer/screens/sync/conflictDiff';
import { makeBackendRig, newBuyerValues } from './helpers';

const pdf = (text = 'one') => Buffer.from(`%PDF-1.4 ${text}`);
const builder = (brochure?: FileValue) =>
  newBuyerValues({ party: 'builder', name: 'Marudham Homes', data: brochure ? { brochure } : {} });
type Rig = Awaited<ReturnType<typeof makeBackendRig>>;
const brochureOf = (rig: Rig, id: string) =>
  rig.requirements.get(id).requirement?.data['brochure'] as FileValue;
const driveFiles = (rig: Rig) => rig.adapter.fileIds().filter((f) => f.includes('Files/'));

describe('which files can be added', () => {
  it('needs both the name and the contents to be a PDF, Word, Excel or PowerPoint file', () => {
    const zip = Buffer.from('PK\u0003\u0004rest');
    expect(attachmentTypeOf('a.pdf', pdf())).toBe('PDF');
    expect(attachmentTypeOf('A.DOCX', zip)).toBe('DOCX');
    expect(attachmentTypeOf('a.xlsx', zip)).toBe('XLSX');
    expect(attachmentTypeOf('a.pptx', zip)).toBe('PPTX');
    expect(attachmentTypeOf('a.pdf', zip)).toBeNull();
    expect(attachmentTypeOf('a.exe', pdf())).toBeNull();
    expect(attachmentTypeOf('a.pdf.exe', pdf())).toBeNull();
    expect(attachmentTypeOf('a.docm', zip)).toBeNull(); // may hold macros
  });

  it('makes a file name Windows accepts, always with the extension of its type', () => {
    expect(safeFileName('..\\..\\evil.exe', 'PDF')).toBe('evil.pdf');
    expect(safeFileName('Lake: View? "2026".pdf', 'PDF')).toBe('Lake View 2026.pdf');
    expect(safeFileName('con.pdf', 'PDF')).toBe('File con.pdf');
    expect(safeFileName('???.pdf', 'PDF')).toBe('File.pdf');
    expect(safeFileName('விலை.xlsx', 'XLSX')).toBe('விலை.xlsx');
    expect(() => safeFileName('a.exe', 'EXE')).toThrow();
  });

  it('says why a file was refused, and keeps nothing', async () => {
    const rig = await makeBackendRig();
    const keep = (name: string, data: Uint8Array) => () => rig.attachments.keep({ name, data });
    expect(keep('a.pdf', new Uint8Array())).toThrow('This file is empty.');
    expect(keep('a.png', pdf())).toThrow('Only PDF, Word, Excel and PowerPoint files can be added.');
    expect(keep('a.pdf', new Uint8Array(25 * 1024 * 1024 + 1))).toThrow('larger than 25 MB');
    expect(() => rig.attachments.keep({ name: 'a.pdf', error: 'This file could not be read.' })).toThrow(
      'could not be read',
    );
    expect(rig.attachmentStore.entries()).toEqual([]);
  });
});

describe('a file on a record', () => {
  it('uploads before the record is sent, and once only', async () => {
    const rig = await makeBackendRig();
    const file = rig.attachments.keep({ name: 'Lake View.pdf', data: pdf() });
    const { id } = rig.requirements.saveChanges({ values: builder(file) });
    await rig.settle();
    const saved = brochureOf(rig, id);
    expect(saved).toMatchObject({ id: file.id, name: 'Lake View.pdf', type: 'PDF' });
    expect(await rig.adapter.getFile(saved.driveFileId ?? '')).toEqual(pdf());
    expect((await rig.adapter.get('requirements', id))?.data['brochure']).toEqual(saved);
    expect(rig.requirements.get(id).requirement?.number).toMatch(/^YR-\d+$/);
    expect(rig.requirements.get(id).unsynced).toBe(false);

    // The form was opened before the upload finished, so its copy does not know the shared id yet.
    rig.requirements.saveChanges({ id, values: { ...builder(file), locationText: 'Adyar' } });
    await rig.settle();
    expect(brochureOf(rig, id)).toEqual(saved);
    expect(driveFiles(rig)).toHaveLength(1);
  });

  it('waits on this PC while offline, then goes with an edit to an existing record', async () => {
    const rig = await makeBackendRig();
    const { id } = rig.requirements.saveChanges({ values: builder() });
    await rig.settle();
    rig.adapter.setOffline(true);
    const file = rig.attachments.keep({ name: 'Plan.pdf', data: pdf() });
    rig.requirements.saveChanges({ id, values: builder(file) });
    await rig.settle();
    expect(rig.requirements.get(id).unsynced).toBe(true);
    // It opens from this PC, and it cannot be edited there by mistake.
    const path = await rig.attachments.pathToOpen({ fileId: file.id, requirementId: id });
    expect(basename(path)).toBe('Plan.pdf');
    expect(statSync(path).mode & 0o200).toBe(0);

    rig.adapter.setOffline(false);
    await rig.settle();
    expect(brochureOf(rig, id).driveFileId).toBeTruthy();
    expect(rig.requirements.get(id).unsynced).toBe(false);
  });

  it('keeps an edit that was saved while the file was uploading', async () => {
    const rig = await makeBackendRig();
    const file = rig.attachments.keep({ name: 'Plan.pdf', data: pdf() });
    const put = rig.adapter.putFile.bind(rig.adapter);
    let id = '';
    rig.adapter.putFile = async (...args) => {
      rig.requirements.saveChanges({ id, values: { ...builder(file), locationText: 'Adyar' } });
      return put(...args);
    };
    id = rig.requirements.saveChanges({ values: builder(file) }).id;
    await rig.settle();
    const shared = await rig.adapter.get('requirements', id);
    expect(shared?.locationText).toContain('Adyar');
    expect((shared?.data['brochure'] as FileValue).driveFileId).toBeTruthy();
    expect(driveFiles(rig)).toHaveLength(1);
  });

  it('is downloaded on another computer the first time it is opened', async () => {
    const rig = await makeBackendRig();
    const file = rig.attachments.keep({ name: 'Plan.pdf', data: pdf('two') });
    const { id } = rig.requirements.saveChanges({ values: builder(file) });
    await rig.settle();
    const ask = { fileId: file.id, requirementId: id };
    rig.attachmentStore.remove(file.id as string); // as on a computer that never had it

    rig.adapter.setOffline(true);
    await expect(rig.attachments.pathToOpen(ask)).rejects.toThrow('not on this PC yet');
    rig.adapter.setOffline(false);
    expect(readFileSync(await rig.attachments.pathToOpen(ask))).toEqual(pdf('two'));
    rig.adapter.setOffline(true);
    expect(existsSync(await rig.attachments.pathToOpen(ask))).toBe(true); // kept for next time
  });

  it('opens only files the record names, and refuses one that is not what it says', async () => {
    const rig = await makeBackendRig();
    const { fileId: other } = await rig.adapter.putFile('Private/x', Buffer.from('MZ program'), 'x');
    const { id } = rig.requirements.saveChanges({
      values: builder({ id: '01FAKEFILE', name: 'x.pdf', type: 'PDF', driveFileId: other }),
    });
    await expect(rig.attachments.pathToOpen({ fileId: '01OTHERFILE', requirementId: id })).rejects.toThrow(
      'no longer here',
    );
    await expect(rig.attachments.pathToOpen({ fileId: '../../secret' })).rejects.toThrow();
    await expect(rig.attachments.pathToOpen({ fileId: '01FAKEFILE', requirementId: id })).rejects.toThrow(
      'could not be opened',
    );
  });

  it('says what to do when the file has gone from this PC before it was sent', async () => {
    const rig = await makeBackendRig();
    rig.adapter.setOffline(true);
    const file = rig.attachments.keep({ name: 'Plan.pdf', data: pdf() });
    const { id } = rig.requirements.saveChanges({ values: builder(file) });
    await rig.settle();
    rig.attachmentStore.remove(file.id as string);
    rig.adapter.setOffline(false);
    const status = await rig.settle();
    expect(status).toMatchObject({ kind: 'problem' });
    expect(status.kind === 'problem' && status.message).toBe(
      'Plan.pdf is no longer on this PC. Open Marudham Homes and add the file again.',
    );
    // Adding it again clears the problem.
    const again = rig.attachments.keep({ name: 'Plan.pdf', data: pdf() });
    rig.requirements.saveChanges({ id, values: builder(again) });
    expect((await rig.settle()).kind).toBe('upToDate');
  });

  it('goes from the shared folder and this PC when a deleted record is removed for good', async () => {
    const rig = await makeBackendRig('u-admin');
    const file = rig.attachments.keep({ name: 'Plan.pdf', data: pdf() });
    const { id } = rig.requirements.saveChanges({ values: builder(file) });
    await rig.settle();
    rig.requirements.softDelete(id);
    await rig.settle();
    expect(driveFiles(rig)).toHaveLength(1); // still there to restore
    rig.advanceDays(31);
    expect(await rig.requirements.purgeExpired()).toBe(1);
    expect(driveFiles(rig)).toHaveLength(0);
    expect(rig.attachmentStore.path(file.id as string)).toBeNull();
  });

  it('cleans up copies nobody uses after two days, and keeps the ones in records and drafts', async () => {
    const rig = await makeBackendRig();
    const [used, drafted, unused, recent] = ['a.pdf', 'b.pdf', 'c.pdf', 'd.pdf'].map(
      (name) => rig.attachments.keep({ name, data: pdf(name) }) as FileValue & { id: string },
    );
    if (!used || !drafted || !unused || !recent) throw new Error('no files');
    rig.requirements.saveChanges({ values: builder(used) });
    rig.requirements.saveDraft({ values: builder(drafted) });
    const old = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000);
    for (const f of [used, drafted, unused]) utimesSync(join(rig.attachmentStore.dir, f.id), old, old);
    rig.attachments.sweep();
    expect(
      rig.attachmentStore
        .entries()
        .map((e) => e.id)
        .sort(),
    ).toEqual([used.id, drafted.id, recent.id].sort());
    await rig.settle();
  });

  it('reads as its name in the conflict window, and the same file is not a difference', () => {
    const file = { id: '01A', name: 'Plan.pdf', type: 'PDF' };
    expect(showValue(file)).toBe('Plan.pdf');
    const at = (brochure: unknown) => ({ data: { brochure } });
    expect(diffRecords(at(file), at({ ...file, driveFileId: 'x' }))).toEqual([]);
    expect(diffRecords(at(file), at({ ...file, id: '01B' }))).toHaveLength(1);
  });
});
