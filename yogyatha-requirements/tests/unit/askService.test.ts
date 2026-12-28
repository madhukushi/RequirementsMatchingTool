import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import ExcelJS from 'exceljs';
import { AiUnavailableError, type AiProvider, type AiRequest } from '../../src/main/ai/AiProvider';
import { isThisComputer, localModel, OllamaProvider } from '../../src/main/ai/OllamaProvider';
import { readQuestion, unsupportedNumbers } from '../../src/shared/askQuestion';
import { makeBackendRig, seedSampleProperties } from './helpers';
import { startFakeOllama } from './helpers/fakeOllama';

const areas = ['Sholinganallur', 'Velachery', 'Adyar', 'Medavakkam', 'வேளச்சேரி'];

describe('reading a question', () => {
  it('finds the type, size, price and area', () => {
    expect(readQuestion('Which land above 2 grounds do we have near Sholinganallur?', areas)).toMatchObject({
      intent: 'find',
      propertyType: 'land',
      grounds: { min: 2, strict: true },
      areas: ['sholinganallur'],
    });
    expect(
      readQuestion('3 BHK flats under 1.1 crore in Velachery, east facing with lift', areas),
    ).toMatchObject({
      propertyType: 'apartment',
      bedrooms: 3,
      price: { max: 11_000_000, strict: true },
      facing: 'east',
      features: ['lift'],
      areas: ['velachery'],
    });
    expect(readQuestion('plots at least 3 grounds up to 90 lakhs', areas)).toMatchObject({
      grounds: { min: 3, strict: false },
      price: { max: 9_000_000, strict: false },
    });
    expect(readQuestion('வேளச்சேரி flats', areas).areas).toHaveLength(1);
  });

  it('knows the three suggested questions, and an ordinary one has no filters', () => {
    expect(readQuestion('Who has not been called this week?', areas)).toMatchObject({
      intent: 'notCalled',
      days: 7,
    });
    expect(readQuestion("Which buyers haven't been called this month?", areas)).toMatchObject({
      intent: 'notCalled',
      days: 30,
      party: 'buyer',
    });
    expect(readQuestion('Draft a reply to Karthik', areas).intent).toBe('draftReply');
    expect(readQuestion('Which builders have 3 BHK ready?', areas)).toMatchObject({
      party: 'builder',
      bedrooms: 3,
      ready: true,
    });
    expect(readQuestion('What did the bank say about the loan?', areas).hasFilters).toBe(false);
  });

  it('spots numbers the sources do not have', () => {
    const evidence = 'Plot 18, 3 grounds, ₹1.65 crore, 7,200 sq ft, ready from 1 Dec 2026';
    expect(
      unsupportedNumbers('We have 2 plots. Plot 18 is 3 grounds at ₹1.65 crore [S1].', evidence),
    ).toEqual([]);
    expect(unsupportedNumbers('It is 7200 sq ft.', evidence)).toEqual([]);
    expect(unsupportedNumbers('It costs ₹1.65 lakh.', evidence)).toEqual(['1.65 lakh']);
    expect(unsupportedNumbers('It has 4 grounds.', evidence)).toEqual(['4 ground']);
    expect(unsupportedNumbers('Built in 1998.', evidence)).toEqual(['1998']);
  });
});

class FakeAi implements AiProvider {
  requests: AiRequest[] = [];
  state: 'ready' | 'noModel' | 'notRunning' = 'ready';
  constructor(public reply: (r: AiRequest, n: number) => string | Promise<string>) {}
  status() {
    return Promise.resolve({ state: this.state, model: 'fake' });
  }
  async complete(r: AiRequest) {
    this.requests.push(r);
    return this.reply(r, this.requests.length);
  }
  download() {
    return Promise.resolve();
  }
}
const says = (answer: string, ...sources: string[]) => JSON.stringify({ answer, sources });

async function setup(reply: FakeAi['reply'] = () => says('Plot 18 is 3 grounds.', 'S1'), user = 'u-priya') {
  const rig = await makeBackendRig(user);
  seedSampleProperties(rig);
  const ai = new FakeAi(reply);
  rig.ctx.ai = ai;
  return { rig, ai };
}

const dirs: string[] = [];
beforeEach(() => void vi.spyOn(console, 'info').mockImplementation(() => undefined));
afterEach(() => {
  vi.restoreAllMocks();
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});
const tempDir = () => {
  const d = mkdtempSync(join(tmpdir(), 'yogyatha-ask-'));
  dirs.push(d);
  return d;
};

describe('AskService.find', () => {
  it('gives the right land near Sholinganallur, with the file and row of each', async () => {
    const { rig } = await setup();
    const f = await rig.ask.find({ question: 'land near Sholinganallur' });
    expect(f.kind).toBe('properties');
    const fromFiles = f.table?.rows.filter(
      (r) => f.sources.find((s) => s.id === r.sourceId)?.kind === 'file',
    );
    expect(fromFiles?.map((r) => r.cells)).toEqual([
      ['Plot 18, Sholinganallur', '3 grounds', '₹1.65 crore'],
      ['Plot 7, Sholinganallur', '2 grounds', '₹1.1 crore'],
    ]);
    expect(f.sources[0]).toMatchObject({ title: 'Land list.xlsx', place: 'row 22', fileType: 'XLSX' });

    const above = await rig.ask.find({
      question: 'Which land above 2 grounds do we have near Sholinganallur?',
    });
    const titles = above.table?.rows.map((r) => r.cells[0]);
    expect(titles).toContain('Plot 18, Sholinganallur');
    expect(titles).not.toContain('Plot 7, Sholinganallur');
  });

  it('names a computer that is off, and never sends a path or a phone number to the window', async () => {
    const { rig } = await setup();
    rig.advanceDays(30); // the sample computers were last seen on the real date
    const f = await rig.ask.find({ question: 'land near Sholinganallur' });
    expect(f.scope).toBe('thisComputer');
    expect(f.off).toEqual(expect.arrayContaining([expect.objectContaining({ files: 83 })]));
    expect(JSON.stringify(f)).not.toMatch(/[6-9]\d{9}/);
  });

  it('lists open records with no call note this week', async () => {
    const { rig } = await setup();
    rig.advanceDays(30);
    const before = await rig.ask.find({ question: 'Who has not been called this week?' });
    expect(before).toMatchObject({ kind: 'notCalled', days: 7, wantsAi: false });
    const first = before.sources[0];
    rig.callNotes.add({ requirementId: first?.requirementId ?? '', callWith: 'buyer', body: 'Spoke today' });
    const after = await rig.ask.find({ question: 'Who has not been called this week?' });
    expect(after.table?.total).toBe((before.table?.total ?? 0) - 1);
  });

  it('finds a person by name, and says so when nothing fits', async () => {
    const { rig } = await setup();
    const f = await rig.ask.find({ question: 'What does Karthik Raman want?' });
    expect(f.table?.rows).toHaveLength(1);
    expect(f.table?.rows[0]?.cells[0]).toBe('Karthik Raman');
    expect(await rig.ask.find({ question: 'zzqq' })).toMatchObject({
      kind: 'nothing',
      table: null,
      wantsAi: false,
    });
    await expect(rig.ask.find({ question: '   ' })).rejects.toThrow('Type a question.');
  });

  it('finds text in files on this computer and opens only those files', async () => {
    const { rig } = await setup(undefined, 'u-admin');
    const folder = join(tempDir(), 'Notes');
    mkdirSync(folder);
    writeFileSync(join(folder, 'bank.md'), 'The loan needs an encumbrance certificate. Call 98400 00112.');
    rig.index.acceptConsent();
    await rig.index.addFolder(folder);
    await rig.indexer.idle();
    const f = await rig.ask.find({ question: 'encumbrance certificate' });
    expect(f).toMatchObject({ kind: 'files', checked: { files: 1 } });
    expect(f.excerpts[0]?.text).toContain('encumbrance');
    expect(JSON.stringify(f)).not.toContain('98400');
    expect(JSON.stringify(f)).not.toContain(JSON.stringify(folder).slice(1, -1));
    expect(rig.ask.fileToOpen({ answerId: f.id, sourceId: 'S1' })).toBe(join(folder, 'bank.md'));
    expect(() => rig.ask.fileToOpen({ answerId: f.id, sourceId: 'S9' })).toThrow('no longer in the list');
  });

  it('says which computer holds a file that is not here', async () => {
    const { rig } = await setup();
    const f = await rig.ask.find({ question: 'land near Sholinganallur' });
    expect(() => rig.ask.fileToOpen({ answerId: f.id, sourceId: 'S1' })).toThrow(
      'This file is on Arun K’s PC',
    );
  });
});

describe('AskService.explain', () => {
  const question = 'land near Sholinganallur';

  it('returns the sentence with its sources, and sends only a few short snippets', async () => {
    const { rig, ai } = await setup(() => says('Plot 18 is 3 grounds at ₹1.65 crore [S1].', 'S1'));
    const f = await rig.ask.find({ question });
    expect(await rig.ask.explain(f.id)).toEqual({
      status: 'ok',
      text: 'Plot 18 is 3 grounds at ₹1.65 crore.',
      sourceIds: ['S1'],
    });
    expect(ai.requests[0]?.user.length).toBeLessThan(4600);
  });

  it('strips phone numbers and emails before the AI sees them', async () => {
    const { rig, ai } = await setup(() => says('Hello Karthik.', 'S1'));
    const karthik = rig.requirements.list({ search: 'Karthik Raman' })[0];
    rig.callNotes.add({
      requirementId: karthik?.id ?? '',
      callWith: 'buyer',
      body: 'New number 98400 12345, mail k@example.com',
    });
    const f = await rig.ask.find({ question: 'Draft a reply to Karthik Raman on 9840012345' });
    expect(f.kind).toBe('reply');
    await rig.ask.explain(f.id);
    expect(ai.requests[0]?.user).toContain('New number [phone], mail [email]');
    expect(ai.requests[0]?.user).not.toMatch(/98400|example\.com/);
  });

  it('tries once more after a bad reply, then hides an answer the files do not support', async () => {
    const good = says('Plot 18 is 3 grounds.', 'S1');
    const retry = await setup((_r, n) => (n === 1 ? 'not json' : good));
    const a = await retry.rig.ask.find({ question });
    expect(await retry.rig.ask.explain(a.id)).toMatchObject({ status: 'ok' });

    const wrong = await setup(() => says('Plot 18 costs ₹9.9 crore.', 'S1'));
    const b = await wrong.rig.ask.find({ question });
    expect(await wrong.rig.ask.explain(b.id)).toEqual({ status: 'unsupported' });
    expect(wrong.ai.requests).toHaveLength(2);
  });

  it('falls back when the AI is missing or stops', async () => {
    const { rig, ai } = await setup(() => {
      throw new AiUnavailableError();
    });
    const f = await rig.ask.find({ question });
    expect(await rig.ask.explain(f.id)).toEqual({ status: 'unavailable' });
    ai.state = 'notRunning';
    expect(await rig.ask.explain(f.id)).toEqual({ status: 'unavailable' });
    expect(ai.requests).toHaveLength(1);
  });

  it('stops the AI when a new question is asked', async () => {
    const { rig, ai } = await setup(
      (r) => new Promise((_ok, fail) => r.signal.addEventListener('abort', () => fail(new Error('aborted')))),
    );
    const f = await rig.ask.find({ question });
    const slow = rig.ask.explain(f.id);
    await vi.waitFor(() => expect(ai.requests).toHaveLength(1));
    await rig.ask.find({ question: 'villas' });
    expect(await slow).toEqual({ status: 'cancelled' });
  });

  it('logs only the length and the time, never the question', async () => {
    const { rig } = await setup();
    const f = await rig.ask.find({ question });
    await rig.ask.explain(f.id);
    const logged = JSON.stringify(vi.mocked(console.info).mock.calls);
    expect(logged).toContain('24 letters');
    expect(logged).not.toContain('Sholinganallur');
  });
});

describe('using an answer', () => {
  it('matches the properties with open buyers', async () => {
    const { rig } = await setup();
    const f = await rig.ask.find({ question: '3 BHK flats in Velachery' });
    expect(f.canMatchBuyers).toBe(true);
    const m = await rig.ask.matchBuyers(f.id);
    expect(m.kind).toBe('matchBuyers');
    expect(m.table?.rows.map((r) => r.cells[0])).toContain('Karthik Raman');
  });

  it('saves the table as Excel', async () => {
    const { rig } = await setup();
    const f = await rig.ask.find({ question: 'land near Sholinganallur' });
    const path = join(tempDir(), 'a.xlsx');
    await rig.ask.saveExcel(f.id, ['Plot', 'Size', 'Asking price', 'Found in'], path);
    const book = new ExcelJS.Workbook();
    await book.xlsx.readFile(path);
    const sheet = book.worksheets[0];
    expect(sheet?.getCell('A2').value).toBe('Plot 18, Sholinganallur');
    expect(sheet?.getCell('D2').value).toBe('Land list.xlsx, row 22');
  });

  it('lets only an admin download the model', async () => {
    const staff = await setup();
    await expect(staff.rig.ask.download()).rejects.toMatchObject({ code: 'FORBIDDEN' });
    const admin = await setup(undefined, 'u-admin');
    expect((await admin.rig.ask.download()).state).toBe('ready');
  });
});

describe('OllamaProvider', () => {
  it('only ever talks to this computer', () => {
    expect(isThisComputer('http://127.0.0.1:11434')).toBe(true);
    for (const url of ['http://10.0.0.5:11434', 'https://example.com', 'http://127.0.0.1.example.com', 'x'])
      expect(isThisComputer(url)).toBe(false);
  });

  it('checks for the model, downloads it with progress, and asks for JSON', async () => {
    const fake = await startFakeOllama(() => says('Hello', 'S1'));
    try {
      const ai = new OllamaProvider(fake.url);
      fake.state.hasModel = false;
      expect((await ai.status()).state).toBe('noModel');
      const signal = new AbortController().signal;
      fake.state.pullFails = true;
      await expect(ai.download(() => undefined, signal)).rejects.toThrow();
      fake.state.pullFails = false;
      const seen: (number | null)[] = [];
      await ai.download((p) => seen.push(p), signal);
      expect(seen).toContain(50);
      expect((await ai.status()).state).toBe('ready');
      expect(await ai.complete({ system: 's', user: 'u', schema: { type: 'object' }, signal })).toContain(
        'Hello',
      );
      expect(fake.state.chats[0]).toMatchObject({
        model: localModel,
        format: { type: 'object' },
        think: false,
      });
    } finally {
      await fake.close();
    }
    const gone = new OllamaProvider(fake.url);
    expect((await gone.status()).state).toBe('notRunning');
  });
});
