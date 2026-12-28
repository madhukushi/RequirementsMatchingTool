import { mkdirSync, mkdtempSync, renameSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chunkParts } from '../../src/main/files/chunk';
import { extract } from '../../src/main/files/extractors';
import { Indexer } from '../../src/main/files/Indexer';
import { IndexStore } from '../../src/main/files/IndexStore';
import { stripContacts } from '../../src/shared/sanitize';
import type { IndexProgress } from '../../src/shared/files';
import type { StoredProperty } from '../../src/shared/properties';
import { writeDocx, writePdf, writePptx, writeXlsx } from './helpers/fileFixtures';

const dirs: string[] = [];
const indexers: Indexer[] = [];
const stores: IndexStore[] = [];
afterEach(async () => {
  for (const i of indexers.splice(0)) await i.close();
  for (const st of stores.splice(0)) st.close();
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

const tempDir = () => {
  const d = mkdtempSync(join(tmpdir(), 'yogyatha-index-'));
  dirs.push(d);
  return d;
};

const flats: (string | number)[][] = [
  [
    'Builder',
    'Flat',
    'Price (lakh)',
    'Sq ft',
    'BHK',
    'Location',
    'Facing',
    'Floor',
    'Possession',
    'Amenities',
    'Contact',
  ],
  [
    'Marudham Homes',
    '7B',
    105,
    1420,
    '3 BHK',
    'Velachery',
    'East',
    7,
    'Feb 2027',
    'Lift, covered car park',
    '98400 00112',
  ],
  [
    'Marudham Homes',
    '4A',
    98,
    1380,
    '3 BHK',
    'Velachery',
    'North',
    4,
    'Ready to move',
    'Lift',
    'arun@example.com',
  ],
  ['', '', '', '', '', '', '', '', '', '', ''],
  ['Note: prices change weekly', '', '', '', '', '', '', '', '', '', ''],
];

async function setup(options: { watch?: boolean } = {}) {
  const root = tempDir();
  const folder = join(root, 'Land and builder lists');
  mkdirSync(folder);
  const store = IndexStore.open(join(root, 'index.db'));
  stores.push(store);
  const published: StoredProperty[][] = [];
  const progress: IndexProgress[] = [];
  const clock = () => new Date('2026-12-28T10:00:00.000Z');
  const indexer = new Indexer({
    store,
    computerName: 'Arun K’s PC',
    clock,
    watch: options.watch ?? false,
    onProperties: (rows) => published.push(rows),
    onProgress: (p) => progress.push(p),
  });
  indexers.push(indexer);
  return { root, folder, store, indexer, published, progress };
}

describe('readers', () => {
  it('reads a spreadsheet row by row as "column: value" pairs, with the sheet and row number', async () => {
    const dir = tempDir();
    await writeXlsx(join(dir, 'a.xlsx'), { Flats: flats });
    const got = await extract(join(dir, 'a.xlsx'), 'xlsx');
    expect(got.parts[0]).toEqual({
      location: 'Flats, row 2',
      text: expect.stringContaining('Builder: Marudham Homes; Flat: 7B; Price (lakh): 105'),
    });
    expect(got.sheets?.[0]?.headers[0]).toBe('Builder');
    expect(got.sheets?.[0]?.rows.map((r) => r.row)).toEqual([2, 3, 5]);
  });

  it('reads Word paragraphs, PowerPoint slides with notes, and PDF pages', async () => {
    const dir = tempDir();
    await writeDocx(join(dir, 'a.docx'), ['First call summary', 'Plot near Sholinganallur, 3 grounds']);
    expect((await extract(join(dir, 'a.docx'), 'docx')).parts).toEqual([
      { location: 'paragraph 1', text: 'First call summary' },
      { location: 'paragraph 2', text: 'Plot near Sholinganallur, 3 grounds' },
    ]);

    await writePptx(join(dir, 'a.pptx'), [
      { text: 'Site visit plan', notes: 'Bring the title papers' },
      { text: 'Route map' },
    ]);
    expect((await extract(join(dir, 'a.pptx'), 'pptx')).parts).toEqual([
      { location: 'slide 1', text: 'Site visit plan\nNotes: Bring the title papers' },
      { location: 'slide 2', text: 'Route map' },
    ]);

    writePdf(join(dir, 'a.pdf'), ['Antony title papers', 'Survey number 42']);
    const pdf = await extract(join(dir, 'a.pdf'), 'pdf');
    expect(pdf.parts.map((p) => [p.location, p.text])).toEqual([
      ['page 1', 'Antony title papers'],
      ['page 2', 'Survey number 42'],
    ]);
    expect(pdf.needsOcr).toBe(false);
  });

  it('marks a PDF with no text on any page as a scan', async () => {
    const dir = tempDir();
    writePdf(join(dir, 'scan.pdf'), ['', '']);
    expect(await extract(join(dir, 'scan.pdf'), 'pdf')).toMatchObject({ parts: [], needsOcr: true });
  });

  it('splits Markdown by heading and plain text by paragraph', async () => {
    const dir = tempDir();
    writeFileSync(join(dir, 'a.md'), '# Plots\nThree plots\n## Flats\nTwo flats\n');
    expect((await extract(join(dir, 'a.md'), 'md')).parts).toEqual([
      { location: 'Plots', text: 'Three plots' },
      { location: 'Flats', text: 'Two flats' },
    ]);
    writeFileSync(join(dir, 'a.txt'), 'one\n\ntwo');
    expect((await extract(join(dir, 'a.txt'), 'txt')).parts.map((p) => p.location)).toEqual([
      'paragraph 1',
      'paragraph 2',
    ]);
  });

  it('chunks to 500 to 800 characters, joins spreadsheet rows, and keeps each page apart', () => {
    const row = (n: number) => ({ location: `Flats, row ${n}`, text: 'x'.repeat(120) });
    const rows = chunkParts([1, 2, 3, 4, 5, 6, 7].map(row));
    expect(rows.every((c) => c.text.length <= 800)).toBe(true);
    expect(rows[0]?.location).toBe('Flats, rows 1 to 5');
    expect(rows.length).toBeLessThan(7);
    const pages = chunkParts([
      { location: 'page 1', text: 'short' },
      { location: 'page 2', text: 'also short' },
    ]);
    expect(pages.map((c) => c.location)).toEqual(['page 1', 'page 2']);
    const long = chunkParts([{ location: 'page 1', text: 'word '.repeat(500) }]);
    expect(long.length).toBeGreaterThan(2);
    expect(long.every((c) => c.text.length <= 800)).toBe(true);
  });

  it('takes out phone numbers and email addresses', () => {
    expect(stripContacts('Call 98400 00112 or +91 9840000112 or mail arun@example.com now')).toBe(
      'Call [phone] or [phone] or mail [email] now',
    );
    // Prices and areas are not phone numbers.
    expect(stripContacts('₹1,05,00,000 for 1420 sq ft, row 34')).toBe('₹1,05,00,000 for 1420 sq ft, row 34');
  });
});

describe('Indexer', () => {
  it('reads the folder, finds property rows, and keeps phone numbers out of the index', async () => {
    const { folder, indexer, store, published } = await setup();
    await writeXlsx(join(folder, 'Available flats Dec.xlsx'), { Flats: flats });
    await writeDocx(join(folder, 'Call summary.docx'), ['Customer called from 98400 00112 about a plot']);
    writePdf(join(folder, 'Antony title papers.pdf'), ['Clear title for the plot in Sholinganallur']);
    writeFileSync(join(folder, 'notes.md'), '# Plots\nSemmancheri corner plot');
    mkdirSync(join(folder, '.hidden'));
    writeFileSync(join(folder, '.hidden', 'secret.txt'), 'hidden');
    writeFileSync(join(folder, '~$Call summary.docx'), 'lock file');
    writeFileSync(join(folder, 'photo.jpg'), 'not indexed');

    await indexer.setFolders([folder]);
    await indexer.idle();

    const p = indexer.progress();
    expect(p).toMatchObject({ state: 'idle', indexed: 4, waiting: 0, needsOcr: 0, unreadable: 0 });
    expect(p.lastRunAt).toBe('2026-12-28T10:00:00.000Z');
    expect(indexer.fileTypes().sort()).toEqual(['DOCX', 'MD', 'PDF', 'XLSX']);

    // Contacts are gone from the searchable text.
    expect(store.search('98400', 5, 'pc')).toEqual([]);
    expect(store.search('example.com', 5, 'pc')).toEqual([]);

    // Property rows: both flats, with the price and the facts from the columns.
    const rows = published.at(-1) as StoredProperty[];
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      title: 'Marudham Homes, flat 7B',
      propertyType: 'apartment',
      locationText: 'Velachery',
      priceMin: 10_500_000,
      priceMax: 10_500_000,
      sizeSqft: 1420,
      bedrooms: 3,
      facing: 'east',
      floor: 7,
      features: ['covered car park', 'lift'],
      readyFrom: '2027-02-01',
      source: {
        fileType: 'XLSX',
        fileName: 'Available flats Dec.xlsx',
        locator: 'row 2',
        computerName: 'Arun K’s PC',
      },
      path: join(folder, 'Available flats Dec.xlsx'),
    });
    expect(rows[1]).toMatchObject({ readyFrom: '2026-12-28', features: ['lift'], floor: 4, facing: 'north' });
    expect(rows[0]?.id).not.toBe(rows[1]?.id);
  });

  it('finds land and villa sheets by their file or sheet name, and reads grounds from the plot size', async () => {
    const { folder, indexer, published } = await setup();
    await writeXlsx(join(folder, 'Land list 2026.xlsx'), {
      Plots: [
        ['Plot', 'Location', 'Sq ft', 'Price'],
        ['18', 'Sholinganallur', 7200, '1.65 cr'],
        ['no price or size here', 'Adyar', '', ''],
      ],
    });
    await indexer.setFolders([folder]);
    await indexer.idle();
    const rows = published.at(-1) as StoredProperty[];
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      title: 'Plot 18',
      propertyType: 'land',
      grounds: 3,
      priceMin: 16_500_000,
      locationText: 'Sholinganallur',
    });
    expect(rows[0]?.bedrooms).toBeUndefined();
  });

  it('reads a changed file again, and leaves an unchanged one alone even if its time changed', async () => {
    const { folder, indexer, store } = await setup();
    const file = join(folder, 'notes.md');
    writeFileSync(file, '# Plots\nSemmancheri corner plot');
    await indexer.setFolders([folder]);
    await indexer.idle();
    const first = store.fileByPath(file);
    expect(store.search('semmancheri', 5, 'pc')).toHaveLength(1);

    // Same content, new time: the hash is the same, so nothing is read again.
    utimesSync(file, new Date(), new Date(Date.now() + 60_000));
    await indexer.rescan();
    await indexer.idle();
    const touched = store.fileByPath(file);
    expect(touched?.id).toBe(first?.id);
    expect(touched?.modifiedAt).not.toBe(first?.modifiedAt);

    // New content: read again.
    writeFileSync(file, '# Plots\nNavalur main road plot');
    await indexer.rescan();
    await indexer.idle();
    expect(store.search('semmancheri', 5, 'pc')).toEqual([]);
    expect(store.search('navalur', 5, 'pc')).toHaveLength(1);
  });

  it('removes files that are deleted, and everything from a folder that is removed', async () => {
    const { root, folder, indexer, store, published } = await setup();
    const other = join(root, 'Customers');
    mkdirSync(other);
    await writeXlsx(join(folder, 'flats.xlsx'), { Flats: flats });
    writeFileSync(join(other, 'a.md'), '# Notes\nKarthik wants east facing');
    await indexer.setFolders([folder, other]);
    await indexer.idle();
    expect(indexer.progress().indexed).toBe(2);
    expect(store.countUnder(other)).toBe(1);

    rmSync(join(other, 'a.md'));
    await indexer.rescan();
    await indexer.idle();
    expect(indexer.progress().indexed).toBe(1);
    expect(store.search('karthik', 5, 'pc')).toEqual([]);

    await indexer.setFolders([other]);
    await indexer.idle();
    expect(indexer.progress().indexed).toBe(0);
    // The property rows from the removed folder are withdrawn.
    expect(published.at(-1)).toEqual([]);
  });

  it('pause stops reading and resume carries on', async () => {
    const { folder, indexer } = await setup();
    for (let i = 0; i < 4; i += 1) writeFileSync(join(folder, `n${i}.md`), `# H\nitem ${i}`);
    indexer.pause();
    await indexer.setFolders([folder]);
    await indexer.idle();
    expect(indexer.progress()).toMatchObject({ state: 'paused', indexed: 0, waiting: 4 });
    indexer.resume();
    await indexer.idle();
    expect(indexer.progress()).toMatchObject({ state: 'idle', indexed: 4, waiting: 0 });
  });

  it('says which files could not be read: scans, damaged files and files over 50 MB', async () => {
    const { folder, indexer } = await setup();
    writePdf(join(folder, 'scan.pdf'), ['']);
    writeFileSync(join(folder, 'broken.xlsx'), 'this is not a workbook');
    writeFileSync(join(folder, 'huge.txt'), Buffer.alloc(51 * 1024 * 1024, 'a'));
    writeFileSync(join(folder, 'fine.txt'), 'fine');
    await indexer.setFolders([folder]);
    await indexer.idle();
    expect(indexer.progress()).toMatchObject({ indexed: 1, needsOcr: 1, unreadable: 1, tooBig: 1 });
  });

  it('reports progress while it works and tells the app when it is done', async () => {
    const { folder, indexer, progress } = await setup();
    for (let i = 0; i < 3; i += 1) writeFileSync(join(folder, `n${i}.md`), `# H\nitem ${i}`);
    await indexer.setFolders([folder]);
    await indexer.idle();
    expect(progress.some((p) => p.state === 'indexing' || p.state === 'scanning')).toBe(true);
    expect(progress.at(-1)).toMatchObject({ state: 'idle', indexed: 3, waiting: 0 });
  });

  it('keeps nothing when there are no folders, and publishes nothing', async () => {
    const { indexer, published } = await setup();
    await indexer.start();
    await indexer.idle();
    expect(indexer.progress()).toMatchObject({ state: 'idle', indexed: 0 });
    expect(published).toEqual([]);
  });

  it('keeps what it read from a folder that cannot be opened now, such as an unplugged drive', async () => {
    const { root, folder, store, indexer } = await setup();
    for (let n = 0; n < 5; n += 1) writePdf(join(folder, `list ${n}.pdf`), ['Plot in Navalur']);
    indexer.setFolders([folder]);
    await indexer.idle();
    const before = store.counts().total;
    expect(before).toBeGreaterThan(0);
    renameSync(folder, join(root, 'unplugged'));
    await indexer.rescan();
    await indexer.idle();
    expect(store.counts().total).toBe(before);
  });

  it('reads a folder that is added while another scan is running', async () => {
    const { root, folder, store, indexer } = await setup();
    for (let n = 0; n < 5; n += 1) writePdf(join(folder, `list ${n}.pdf`), ['Plot in Navalur']);
    const second = join(root, 'Second');
    mkdirSync(second);
    writeFileSync(join(second, 'late.md'), '# Late\n\nA villa in Uthandi.');
    indexer.setFolders([folder]);
    indexer.setFolders([folder, second]);
    await indexer.idle();
    expect(store.search('uthandi', 5, 'pc')).toHaveLength(1);
  });

  it('does not read or keep files from a folder that was just removed', async () => {
    const { folder, store, indexer } = await setup();
    for (let n = 0; n < 5; n += 1) writePdf(join(folder, `list ${n}.pdf`), ['Plot in Navalur']);
    indexer.setFolders([folder]);
    indexer.setFolders([]);
    await indexer.idle();
    expect(store.counts().total).toBe(0);
  });

  it('can be closed in the middle of reading', async () => {
    const { folder, store, indexer } = await setup();
    for (let n = 0; n < 5; n += 1) writePdf(join(folder, `list ${n}.pdf`), ['Plot in Navalur']);
    indexer.setFolders([folder]);
    await new Promise((r) => setTimeout(r, 5));
    await indexer.close();
    store.close();
    stores.splice(stores.indexOf(store), 1);
    await new Promise((r) => setTimeout(r, 100)); // anything still running would fail here
  });

  it('notices a new file while watching', async () => {
    const { folder, indexer, store } = await setup({ watch: true });
    await indexer.setFolders([folder]);
    await indexer.idle();
    writeFileSync(join(folder, 'late.md'), '# Late\nBrand new plot in Navalur');
    const deadline = Date.now() + 15_000;
    while (store.search('navalur', 1, 'pc').length === 0 && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 250));
    }
    expect(store.search('navalur', 5, 'pc')).toHaveLength(1);
  }, 30_000);
});

describe('keyword search', () => {
  it('puts text with every word first, treats the last as a prefix, and returns where the words were found', async () => {
    const { folder, indexer, store } = await setup();
    await writeXlsx(join(folder, 'Land list 2026.xlsx'), {
      Plots: [
        ['Plot', 'Location', 'Grounds', 'Price'],
        ['Semmancheri corner plot', 'Sholinganallur', 2.5, '3.1 cr'],
        ['Navalur main road', 'Navalur', 4, '4.8 cr'],
      ],
    });
    writeFileSync(join(folder, 'brochure.md'), '# Location\nThe Sholinganallur site has a lift');
    await indexer.setFolders([folder]);
    await indexer.idle();

    const hits = store.search('sholing', 10, 'Arun K’s PC');
    expect(hits.map((h) => [h.fileName, h.fileType])).toEqual(
      expect.arrayContaining([
        ['Land list 2026.xlsx', 'XLSX'],
        ['brochure.md', 'MD'],
      ]),
    );
    const sheet = hits.find((h) => h.fileType === 'XLSX');
    expect(sheet).toMatchObject({ location: 'Plots, rows 2 to 3', computerName: 'Arun K’s PC' });
    expect(sheet?.snippet).toContain('Semmancheri');
    // No text has both words, so the ones with either are shown.
    expect(store.search('navalur lift', 10, 'pc')).toHaveLength(2);
    // "near" is ignored and "land" comes from the file name, so the right row is first.
    expect(store.search('land near Sholinganallur', 10, 'pc')[0]).toMatchObject({
      fileName: 'Land list 2026.xlsx',
      location: 'Plots, rows 2 to 3',
    });
    expect(store.search('Uthandi', 10, 'pc')).toEqual([]);
    expect(store.search('', 10, 'pc')).toEqual([]);
    // Quotes and operators in the question are only words, never search syntax.
    expect(() => store.search('"; drop table files; --', 10, 'pc')).not.toThrow();
  });
});
