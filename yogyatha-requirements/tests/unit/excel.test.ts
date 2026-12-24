import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import ExcelJS from 'exceljs';
import {
  convertRow,
  missingRequired,
  suggestMapping,
  type ImportContext,
} from '../../src/shared/importExport';
import { requirementSummary } from '../../src/shared/summary';
import type { Requirement } from '../../src/shared/types';
import { visibleWindow } from '../../src/renderer/hooks/useVirtualRows';
import { makeBackendRig } from './helpers';

const ctx: ImportContext = {
  stages: [
    { value: 'new', label: 'New' },
    { value: 'siteVisit', label: 'Site visit' },
  ],
  propertyTypes: [
    { value: 'apartment', label: 'Apartment' },
    { value: 'villa', label: 'Villa' },
  ],
  sizes: [{ value: '3bhk', label: '3 BHK' }],
  users: [
    { value: 'u-priya', label: 'Priya S' },
    { value: 'u-arun', label: 'Arun K' },
  ],
  me: 'u-priya',
};

const good = {
  party: 'Buyer',
  name: 'Rajesh Kumar',
  contact: '98400 00999',
  locationText: 'Velachery',
  propertyType: 'apartment',
  size: '3 BHK',
  price: '95L to 1.1cr',
  stage: 'Site visit',
  handledBy: 'arun k',
};

describe('import column matching', () => {
  it('suggests a column from the header text, ignoring case, spaces and punctuation', () => {
    const m = suggestMapping(['Customer Name', 'Mobile No.', 'AREA', 'Budget', 'Remarks', 'Zodiac']);
    expect(m.name).toBe(0);
    expect(m.locationText).toBe(2);
    expect(m.price).toBe(3);
    expect(m.details).toBe(4);
    expect(m.party).toBe(-1);
  });

  it('uses one sheet column for one field only', () => {
    const m = suggestMapping(['Phone', 'Phone number']);
    expect(m.contact).toBe(0);
    expect(m.altContact).toBe(-1);
  });

  it('lists the required fields that have no column', () => {
    expect(missingRequired(suggestMapping(['Name', 'Mobile']))).toEqual(['party', 'locationText']);
    expect(missingRequired(suggestMapping(['Party', 'Name', 'Mobile', 'Location']))).toEqual([]);
  });
});

describe('import row checks', () => {
  it('turns a good row into record values', () => {
    const r = convertRow(good, ctx);
    expect(r).toEqual({
      ok: true,
      values: {
        party: 'buyer',
        name: 'Rajesh Kumar',
        locationText: 'Velachery',
        contact: '9840000999',
        stage: 'siteVisit',
        handledBy: 'u-arun',
        data: { propertyType: 'apartment', size: '3bhk', budget: { min: 9_500_000, max: 11_000_000 } },
      },
    });
  });

  it('keeps the price in the field for its party', () => {
    const r = convertRow({ ...good, party: 'seller', price: '2.4 crore' }, ctx);
    expect(r.ok && r.values.data['askingPrice']).toEqual({ min: 24_000_000, max: 24_000_000 });
  });

  it('fills the stage and handled-by when the columns are empty', () => {
    const r = convertRow({ ...good, stage: '', handledBy: '' }, ctx);
    expect(r.ok && [r.values.stage, r.values.handledBy]).toEqual(['new', 'u-priya']);
  });

  const reason = (cells: Partial<typeof good>) => {
    const r = convertRow({ ...good, ...cells }, ctx);
    return r.ok ? 'ok' : r.reason;
  };

  it('rejects a mobile number that is not 10 digits, with the reason from the form', () => {
    expect(reason({ contact: '90030 001' })).toBe(
      'Mobile number “90030 001”: This number has only 8 digits. A mobile number needs 10.',
    );
    expect(reason({ contact: '' })).toBe('Mobile number is empty.');
    expect(reason({ contact: '98400abc99' })).toContain('can only have digits');
  });

  it('rejects an alternate mobile that is not 10 digits', () => {
    expect(reason({ altContact: '12345' } as never)).toContain('Alternate mobile');
  });

  it('rejects the other problems it can name', () => {
    expect(reason({ party: '' })).toBe('Party is empty. Use Buyer, Seller or Builder.');
    expect(reason({ party: 'tenant' })).toBe('Party “tenant” is not Buyer, Seller or Builder.');
    expect(reason({ name: ' ' })).toBe('Name is empty.');
    expect(reason({ locationText: '' })).toBe('Location is empty.');
    expect(reason({ propertyType: 'castle' })).toBe('Property type “castle” is not in the list.');
    expect(reason({ size: '9 BHK' })).toBe('Size “9 BHK” is not in the list.');
    expect(reason({ stage: 'Dreaming' })).toBe('Stage “Dreaming” is not in the list.');
    expect(reason({ handledBy: 'Nobody' })).toBe('Handled by “Nobody” is not a user.');
    expect(reason({ price: 'cheap' })).toContain('is not an amount');
  });

  it('accepts Buyers, sellers and Builders in plural and any case', () => {
    expect(reason({ party: 'SELLERS' })).toBe('ok');
  });
});

describe('Requirement column text', () => {
  const labelOf = (key: string, value: string) =>
    ({ sizes: { '3bhk': '3 BHK' }, propertyTypes: { apartment: 'Apartment', villa: 'Villa' } })[
      key as 'sizes' | 'propertyTypes'
    ]?.[value as never] ?? value;
  const base = {
    party: 'buyer',
    data: { propertyType: 'apartment', size: '3bhk', budget: { min: 9_500_000, max: 11_000_000 } },
  } as unknown as Requirement;

  it('joins size, property type and price', () => {
    expect(requirementSummary(base, labelOf)).toBe('3 BHK apartment, ₹95 lakh to ₹1.1 crore');
  });
  it('says "asking" for a seller price', () => {
    const seller = {
      party: 'seller',
      data: { propertyType: 'villa', askingPrice: { min: 24_000_000, max: 24_000_000 } },
    } as unknown as Requirement;
    expect(requirementSummary(seller, labelOf)).toBe('Villa, asking ₹2.4 crore');
  });
  it('falls back to the details text', () => {
    const r = { party: 'buyer', data: { details: 'Wants a quiet street' } } as unknown as Requirement;
    expect(requirementSummary(r, labelOf)).toBe('Wants a quiet street');
  });
});

describe('virtual window', () => {
  it('draws only the rows on screen plus a few extra', () => {
    const w = visibleWindow(0, 580, 58, 20_000);
    expect(w).toEqual({ start: 0, end: 18, lastVisible: 9 });
    const mid = visibleWindow(58 * 10_000, 580, 58, 20_000);
    expect(mid.start).toBe(9_992);
    expect(mid.end - mid.start).toBeLessThan(30);
  });
  it('stops at the last row and handles an empty list', () => {
    expect(visibleWindow(58 * 19_990, 580, 58, 20_000).end).toBe(20_000);
    expect(visibleWindow(0, 580, 58, 0)).toEqual({ start: 0, end: 0, lastVisible: -1 });
    expect(visibleWindow(0, 580, 58, 3)).toEqual({ start: 0, end: 3, lastVisible: 2 });
  });
});

describe('Excel import and export (real .xlsx files)', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'yr-excel-'));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  async function sheet(rows: (string | number)[][], name = 'people.xlsx') {
    const book = new ExcelJS.Workbook();
    const ws = book.addWorksheet('Sheet1');
    rows.forEach((r) => ws.addRow(r));
    const path = join(dir, name);
    await book.xlsx.writeFile(path);
    return path;
  }
  const header = ['Name', 'Party', 'Mobile', 'Area', 'Budget', 'Property type'];

  it('reads the headers, a sample, the row count and a suggested mapping', async () => {
    const rig = await makeBackendRig();
    const path = await sheet([
      header,
      ['Asha Devi', 'Buyer', 9840011111, 'Adyar', '80 lakh', 'Apartment'],
      ['Bala', 'Seller', 9840022222, 'Adyar', '1.2 cr', 'Villa'],
    ]);
    const info = await rig.excel.openImport(path);
    expect(info.headers).toEqual(header);
    expect(info.rowCount).toBe(2);
    expect(info.sample[0]?.[2]).toBe('9840011111'); // a number cell, shown as text
    expect(info.suggested).toMatchObject({ name: 0, party: 1, contact: 2, locationText: 3, price: 4 });
  });

  it('imports good rows, skips bad ones, and saves the bad ones with the reason', async () => {
    const rig = await makeBackendRig();
    rig.adapter.setOffline(true);
    const path = await sheet([
      header,
      ['Asha Devi', 'Buyer', 9840011111, 'Adyar', '80 lakh', 'Apartment'],
      ['Short Number', 'Buyer', 90030001, 'Adyar', '80 lakh', 'Apartment'],
      ['Bala', 'Seller', '98400 22222', 'Adyar', '1.2 cr', 'Villa'],
      ['Odd Price', 'Buyer', 9840033333, 'Adyar', 'cheap', 'Apartment'],
    ]);
    const info = await rig.excel.openImport(path);
    const request = { importId: info.importId, mapping: info.suggested };

    const preview = rig.excel.preview(request);
    expect(preview).toMatchObject({ valid: 2, rejected: 2, missing: [] });
    expect(preview.problems.map((p) => p.row)).toEqual([3, 5]); // sheet rows, header is row 1
    expect(rig.requirements.list({ search: 'Asha' })).toHaveLength(0); // a preview saves nothing

    const before = rig.requirements.count();
    expect(await rig.excel.run(request)).toMatchObject({
      created: 2,
      rejected: 2,
      skipped: 0,
      stopped: false,
    });
    expect(rig.requirements.count()).toBe(before + 2);
    const asha = rig.requirements.list({ search: 'Asha' })[0];
    expect(asha).toMatchObject({
      party: 'buyer',
      contact: '9840011111',
      locationText: 'Adyar, Chennai', // typed "Adyar" is linked to the saved area
      handledBy: 'u-priya',
    });
    expect(asha?.data).toMatchObject({
      propertyType: 'apartment',
      budget: { min: 8_000_000, max: 8_000_000 },
    });
    // Imported records go to the shared database like any other new record.
    expect(rig.cache.hasPending('requirements', asha?.id ?? '')).toBe(true);
    // One audit line for the file, not one per row.
    const audits = rig.cache.list('auditLog').filter((a) => a.summary.startsWith('Imported 2 requirements'));
    expect(audits).toHaveLength(1);

    const errors = join(dir, 'errors.xlsx');
    expect(await rig.excel.writeErrorList(info.importId, errors)).toBe(2);
    const back = new ExcelJS.Workbook();
    await back.xlsx.readFile(errors);
    const ws = back.worksheets[0];
    expect(ws?.getRow(1).values).toEqual([
      undefined,
      'Row in your file',
      'Why it was not imported',
      ...header,
    ]);
    expect(ws?.getRow(2).getCell(1).value).toBe(3);
    expect(String(ws?.getRow(2).getCell(2).value)).toContain('only 8 digits');
    expect(ws?.getRow(2).getCell(3).value).toBe('Short Number');
    expect(String(ws?.getRow(3).getCell(2).value)).toContain('Price “cheap”');
  });

  it('does not import while a required column is not chosen', async () => {
    const rig = await makeBackendRig();
    const info = await rig.excel.openImport(
      await sheet([header, ['A', 'Buyer', 9840011111, 'Adyar', '', '']]),
    );
    const mapping = { ...info.suggested, contact: -1 };
    expect(rig.excel.preview({ importId: info.importId, mapping }).missing).toEqual(['contact']);
    await expect(rig.excel.run({ importId: info.importId, mapping })).rejects.toThrow(/required/);
  });

  it('refuses a file that is not a workbook, an empty sheet and an unknown import', async () => {
    const rig = await makeBackendRig();
    const bad = join(dir, 'bad.xlsx');
    (await import('node:fs')).writeFileSync(bad, 'not a workbook');
    await expect(rig.excel.openImport(bad)).rejects.toMatchObject({ code: 'VALIDATION' });
    await expect(rig.excel.openImport(await sheet([header], 'empty.xlsx'))).rejects.toMatchObject({
      code: 'VALIDATION',
    });
    expect(() => rig.excel.preview({ importId: 'nope', mapping: suggestMapping(header) })).toThrow(/expired/);
  });

  it('exports what the list shows: same filters, same wording', async () => {
    const rig = await makeBackendRig();
    const path = join(dir, 'out.xlsx');
    const count = await rig.excel.exportList({ search: 'Karthik' }, path);
    expect(count).toBe(1);
    expect(statSync(path).size).toBeGreaterThan(0);
    const book = new ExcelJS.Workbook();
    await book.xlsx.readFile(path);
    const ws = book.worksheets[0];
    expect(ws?.rowCount).toBe(2);
    expect(ws?.getRow(2).values).toEqual([
      undefined,
      'YR-0148',
      'Karthik Raman',
      'Buyer',
      '3 BHK apartment, ₹95 lakh to ₹1.1 crore',
      'Velachery, Chennai',
      '98400 00112',
      '90030 00178',
      'Site visit',
      'Priya S',
      '2026-12-18',
    ]);
    expect(rig.cache.list('auditLog').some((a) => a.action === 'export')).toBe(true);
  });

  it('counts what a delete takes with it', async () => {
    const rig = await makeBackendRig();
    const karthik = rig.requirements.list({ search: 'YR-0148' })[0]?.id ?? '';
    expect(rig.requirements.relatedCounts(karthik)).toEqual({ photos: 0, notes: 3 });
  });
});
