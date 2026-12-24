import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import ExcelJS from 'exceljs';
import { localDay } from '../../src/main/services/RequirementsService';
import { LocalCache } from '../../src/main/storage/LocalCache';
import { backupDaily, backupsKept } from '../../src/main/storage/backups';
import { makeBackendRig, makeRequirement, newBuyerValues } from './helpers';

const dir = mkdtempSync(join(tmpdir(), 'yogyatha-improve-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

async function sheet(rows: (string | number)[][], name: string) {
  const book = new ExcelJS.Workbook();
  const ws = book.addWorksheet('Sheet1');
  rows.forEach((r) => ws.addRow(r));
  const path = join(dir, name);
  await book.xlsx.writeFile(path);
  return path;
}
const header = ['Name', 'Party', 'Mobile', 'Area', 'Budget', 'Property type'];

describe('Duplicate mobile numbers', () => {
  it('finds other records with the number, as the contact or the alternate, and never the record itself', async () => {
    const rig = await makeBackendRig();
    const karthik = rig.requirements.list({ search: 'YR-0148' })[0];
    expect(rig.requirements.duplicates('98400 00112').map((d) => d.number)).toEqual(['YR-0148']);
    expect(rig.requirements.duplicates('9003000178').map((d) => d.number)).toEqual(['YR-0148']);
    expect(rig.requirements.duplicates('9840000112', karthik?.id)).toEqual([]);
    expect(rig.requirements.duplicates('984000011')).toEqual([]); // 9 digits is not a number yet
  });

  it('an import counts rows whose number is on a record or earlier in the file, and leaves them out by default', async () => {
    const rig = await makeBackendRig();
    rig.adapter.setOffline(true);
    const path = await sheet(
      [
        header,
        ['Same As Karthik', 'Buyer', 9840000112, 'Adyar', '', ''],
        ['New One', 'Buyer', 9840077777, 'Adyar', '', ''],
        ['New Twice', 'Seller', 9840077777, 'Adyar', '', ''],
      ],
      'dupes.xlsx',
    );
    const info = await rig.excel.openImport(path);
    const request = { importId: info.importId, mapping: info.suggested };
    const preview = rig.excel.preview(request);
    expect(preview).toMatchObject({ valid: 3, duplicates: 2, rejected: 0 });
    expect(preview.duplicateExamples[0]).toMatchObject({ row: 2, number: 'YR-0148', name: 'Karthik Raman' });

    const before = rig.requirements.count();
    const outcome = await rig.excel.run(request);
    expect(outcome).toMatchObject({ created: 1, skipped: 2, rejected: 0 });
    expect(rig.requirements.count()).toBe(before + 1);

    // The left-out rows are in the saved file, with the reason.
    const errors = join(dir, 'dupe-errors.xlsx');
    expect(await rig.excel.writeErrorList(info.importId, errors)).toBe(2);
    const back = new ExcelJS.Workbook();
    await back.xlsx.readFile(errors);
    expect(String(back.worksheets[0]?.getRow(2).getCell(2).value)).toContain('already on YR-0148');
  });

  it('the person can choose to import the duplicate rows too', async () => {
    const rig = await makeBackendRig();
    rig.adapter.setOffline(true);
    const path = await sheet(
      [header, ['Same As Karthik', 'Buyer', 9840000112, 'Adyar', '', '']],
      'dupes2.xlsx',
    );
    const info = await rig.excel.openImport(path);
    const before = rig.requirements.count();
    const outcome = await rig.excel.run({
      importId: info.importId,
      mapping: info.suggested,
      skipDuplicates: false,
    });
    expect(outcome).toMatchObject({ created: 1, skipped: 0 });
    expect(rig.requirements.count()).toBe(before + 1);
  });
});

describe('Stopping and undoing an import', () => {
  const rows = (n: number) =>
    Array.from({ length: n }, (_, i) =>
      newBuyerValues({ name: `Batch Person ${i}`, contact: `98${String(20_000_000 + i)}` }),
    );

  it('stops after the batch it is on and keeps the rows already added', async () => {
    const rig = await makeBackendRig();
    rig.adapter.setOffline(true);
    let asked = 0;
    const result = await rig.requirements.importMany(rows(250), 'big.xlsx', {
      shouldStop: () => ++asked > 1, // let the first batch of 100 in, then stop
    });
    expect(result.stopped).toBe(true);
    expect(result.created).toHaveLength(100);
    expect(rig.cache.list('auditLog').some((a) => a.summary.includes('stopped before the end'))).toBe(true);
  });

  it('an admin undoes a whole import, and the records can be restored from Deleted', async () => {
    const rig = await makeBackendRig('u-admin');
    rig.adapter.setOffline(true);
    const before = rig.requirements.count();
    const { importId } = await rig.requirements.importMany(rows(3), 'march.xlsx');
    expect(rig.requirements.recentImports()).toMatchObject([{ importId, file: 'march.xlsx', count: 3 }]);

    expect(await rig.requirements.undoImport(importId)).toBe(3);
    expect(rig.requirements.count()).toBe(before);
    expect(rig.requirements.recentImports()).toEqual([]);
    const deleted = rig.requirements.listDeleted().map((d) => d.requirement.name);
    expect(deleted).toContain('Batch Person 0');
    const one = rig.requirements.listDeleted().find((d) => d.requirement.name === 'Batch Person 1');
    rig.requirements.restore(one?.requirement.id ?? '');
    expect(rig.requirements.count()).toBe(before + 1);
  });

  it('staff cannot undo or list imports, and an old import cannot be undone', async () => {
    const staff = await makeBackendRig('u-priya');
    staff.adapter.setOffline(true);
    const { importId } = await staff.requirements.importMany(rows(2), 'x.xlsx');
    expect(() => staff.requirements.recentImports()).toThrow(/admin/i);
    await expect(staff.requirements.undoImport(importId)).rejects.toThrow(/admin/i);

    const admin = await makeBackendRig('u-admin');
    admin.adapter.setOffline(true);
    const old = await admin.requirements.importMany(rows(2), 'old.xlsx');
    admin.advanceDays(8);
    expect(admin.requirements.recentImports()).toEqual([]);
    await expect(admin.requirements.undoImport(old.importId)).rejects.toThrow(/7 days/);
  });
});

describe('Follow-up date', () => {
  it('is saved on the record, filters the list, and is cleared when emptied', async () => {
    const rig = await makeBackendRig();
    rig.adapter.setOffline(true);
    const day = (offset: number) => localDay(new Date(rig.ctx.clock().getTime() + offset * 86_400_000));
    const save = (id: string, followUpOn: string) => {
      const r = rig.requirements.get(id).requirement;
      if (!r) throw new Error('missing');
      return rig.requirements.saveChanges({
        id,
        baseVersion: r.version,
        values: {
          party: r.party,
          name: r.name,
          locationText: r.locationText,
          contact: r.contact,
          stage: r.stage,
          handledBy: r.handledBy,
          data: r.data,
          followUpOn,
        },
      });
    };
    const [a, b] = rig.requirements.list({ stage: 'called' });
    const closed = rig.requirements.list({ stage: 'closed' })[0];
    if (!a || !b || !closed) throw new Error('sample data changed');

    save(a.id, day(-2));
    save(b.id, day(0));
    save(closed.id, day(0)); // a closed record is never "due"

    expect(rig.requirements.list({ followUp: 'overdue' }).map((r) => r.id)).toContain(a.id);
    expect(rig.requirements.list({ followUp: 'overdue' }).map((r) => r.id)).not.toContain(b.id);
    expect(rig.requirements.list({ followUp: 'today' }).map((r) => r.id)).toEqual([b.id]);
    const due = rig.requirements.list({ followUp: 'due' }).map((r) => r.id);
    expect(due).toEqual(expect.arrayContaining([a.id, b.id]));
    expect(due).not.toContain(closed.id);

    const mine = rig.requirements.followUpCounts();
    expect(mine.overdue).toBe(rig.requirements.list({ followUp: 'overdue', handledBy: 'u-priya' }).length);
    expect(mine.today).toBe(rig.requirements.list({ followUp: 'today', handledBy: 'u-priya' }).length);

    expect(save(a.id, '').followUpOn).toBeUndefined();
    expect(rig.requirements.list({ followUp: 'overdue' }).map((r) => r.id)).not.toContain(a.id);
  });

  it('rejects a date that is not a calendar day', async () => {
    const rig = await makeBackendRig();
    expect(() =>
      rig.requirements.saveChanges({ values: newBuyerValues({ followUpOn: 'next week' }) }),
    ).toThrow();
  });
});

describe('Search', () => {
  it('also finds the text fields of the form, such as the property type', async () => {
    const rig = await makeBackendRig();
    const karthik = rig.requirements.list({ search: 'YR-0148' })[0];
    expect(rig.requirements.list({ search: 'apartment' }).map((r) => r.id)).toContain(karthik?.id);
  });
});

describe('WhatsApp link', () => {
  it('is built from the record, not from anything the window sends', async () => {
    const rig = await makeBackendRig();
    const karthik = rig.requirements.list({ search: 'YR-0148' })[0];
    expect(rig.requirements.whatsAppUrl(karthik?.id ?? '')).toBe('https://wa.me/919840000112');
    expect(() => rig.requirements.whatsAppUrl('nope')).toThrow();
  });
});

describe('Daily backup', () => {
  it('copies the database once a day and keeps the last seven', async () => {
    const path = join(dir, 'live.db');
    const cache = LocalCache.open(path);
    cache.createLocal(
      'requirements',
      makeRequirement({ name: 'Saved Before Backup' }),
      '2026-12-01T00:00:00.000Z',
    );
    const first = await backupDaily(cache, dir, '2026-12-01');
    expect(first && existsSync(first)).toBe(true);
    expect(await backupDaily(cache, dir, '2026-12-01')).toBeNull(); // already done today

    // The copy opens as a database and holds the record.
    const copy = LocalCache.open(first ?? '');
    expect(copy.list('requirements').map((r) => r.name)).toContain('Saved Before Backup');
    copy.close();

    for (let d = 2; d <= 9; d += 1) await backupDaily(cache, dir, `2026-12-0${d}`);
    const kept = readdirSync(join(dir, 'backups')).sort();
    expect(kept).toHaveLength(backupsKept);
    expect(kept[0]).toBe('yogyatha-2026-12-03.db');
    cache.close();
  });
});
