import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildSampleProperties } from '../../src/shared/sampleData';
import type { Requirement } from '../../src/shared/types';
import { makeBackendRig, newBuyerValues, seedSampleProperties } from './helpers';

type Rig = Awaited<ReturnType<typeof makeBackendRig>>;

const failsWith = (fn: () => unknown, code: string): string => {
  try {
    fn();
  } catch (err) {
    expect((err as { code?: string }).code).toBe(code);
    return (err as Error).message;
  }
  throw new Error('expected the call to fail');
};

async function rigWithProperties(): Promise<{ rig: Rig; karthik: Requirement }> {
  const rig = await makeBackendRig();
  seedSampleProperties(rig);
  const karthik = rig.requirements.list({ search: 'Karthik Raman' })[0] as Requirement;
  return { rig, karthik };
}

describe('MatchService: a buyer against the properties', () => {
  it('finds the three flats of the Figma example, with the needs shown at the left', async () => {
    const { rig, karthik } = await rigWithProperties();
    const view = rig.matches.view({ requirementId: karthik.id });
    expect(view.cards.map((c) => [c.title, c.met, c.total])).toEqual([
      ['Marudham Homes, flat 7B', 6, 6],
      ['Marudham Homes, flat 4A', 5, 6],
      ['Thaennilam Builders, flat 5C', 4, 6],
    ]);
    expect(view.cards[0]).toMatchObject({
      kind: 'property',
      line: '₹1.05 crore, 1,420 sq ft, Velachery',
      source: {
        fileType: 'XLSX',
        fileName: 'Available flats Dec.xlsx',
        locator: 'row 34',
        computerName: 'Arun K’s PC',
      },
    });
    expect(view.needLines).toEqual([
      { key: 'property', value: '3 BHK apartment' },
      { key: 'budget', value: '₹95 lakh to ₹1.1 crore' },
      { key: 'area', value: 'Velachery, within 2 km' },
      { key: 'mustHave', value: 'Covered car park and lift' },
      { key: 'prefers', value: 'East facing' },
      { key: 'moveIn', value: 'Before April' },
    ]);
    expect(view).toMatchObject({ party: 'buyer', name: 'Karthik Raman', checked: 12, hidden: 0 });
  });

  it('never sends a file path to the screen', async () => {
    const { rig, karthik } = await rigWithProperties();
    const rows = buildSampleProperties(rig.ctx.clock()).map((p) => ({
      ...p,
      path: 'C:\\secret\\Available flats Dec.xlsx',
    }));
    rig.cache.replaceProperties(rows, 'with-paths');
    const view = rig.matches.view({ requirementId: karthik.id });
    expect(JSON.stringify(view)).not.toContain('secret');
  });

  it('keeps the result until something changes, and rebuilds when the record or the files change', async () => {
    const { rig, karthik } = await rigWithProperties();
    const first = rig.matches.view({ requirementId: karthik.id });
    expect(rig.matches.view({ requirementId: karthik.id }).checkedAt).toBe(first.checkedAt);

    // Check again always runs the rules.
    const again = rig.matches.check({ requirementId: karthik.id });
    expect(again.checkedAt > first.checkedAt).toBe(true);

    // A change to the record (here a stage move) makes the saved matches out of date.
    rig.requirements.moveStage({ id: karthik.id, stage: 'negotiation' });
    const afterEdit = rig.matches.view({ requirementId: karthik.id });
    expect(afterEdit.checkedAt > again.checkedAt).toBe(true);

    // So do new property rows.
    rig.cache.replaceProperties(buildSampleProperties(rig.ctx.clock()).slice(0, 2), 'newer files');
    const afterFiles = rig.matches.view({ requirementId: karthik.id });
    expect(afterFiles.checkedAt > afterEdit.checkedAt).toBe(true);
    expect(afterFiles.cards.map((c) => c.title)).toEqual([
      'Marudham Homes, flat 7B',
      'Marudham Homes, flat 4A',
    ]);
    expect(afterFiles.checked).toBe(2);
  });

  it('says nothing was checked when there are no property files yet', async () => {
    const rig = await makeBackendRig();
    const karthik = rig.requirements.list({ search: 'Karthik Raman' })[0] as Requirement;
    const view = rig.matches.view({ requirementId: karthik.id });
    expect(view).toMatchObject({ cards: [], checked: 0 });
    expect(rig.matches.summary({ requirementId: karthik.id })).toEqual({ count: 0, checked: 0 });
  });

  it('summarises for the strip on the form', async () => {
    const { rig, karthik } = await rigWithProperties();
    expect(rig.matches.summary({ requirementId: karthik.id })).toEqual({ count: 3, checked: 12 });
  });

  it('a record that is gone cannot be matched', async () => {
    const { rig } = await rigWithProperties();
    failsWith(() => rig.matches.view({ requirementId: 'nope' }), 'NOT_FOUND');
    failsWith(() => rig.matches.view({}), 'VALIDATION');
  });
});

describe('MatchService: wrong matches', () => {
  it('hides a wrong match, keeps it hidden when checking again, and brings it back on request', async () => {
    const { rig, karthik } = await rigWithProperties();
    const first = rig.matches.view({ requirementId: karthik.id });
    const wrongId = first.cards[1]?.targetId as string;

    const hidden = rig.matches.markWrong({ requirementId: karthik.id, targetId: wrongId, wrong: true });
    expect(hidden.cards.map((c) => c.title)).toEqual([
      'Marudham Homes, flat 7B',
      'Thaennilam Builders, flat 5C',
    ]);
    expect(hidden.hidden).toBe(1);
    expect(hidden.checkedAt).toBe(first.checkedAt);

    const again = rig.matches.check({ requirementId: karthik.id });
    expect(again.cards.map((c) => c.targetId)).not.toContain(wrongId);
    expect(again.hidden).toBe(1);

    const back = rig.matches.markWrong({ requirementId: karthik.id, targetId: wrongId, wrong: false });
    expect(back.cards).toHaveLength(3);
    expect(back.hidden).toBe(0);
  });

  it('refuses a match that is not listed', async () => {
    const { rig, karthik } = await rigWithProperties();
    failsWith(
      () => rig.matches.markWrong({ requirementId: karthik.id, targetId: 'not-a-match', wrong: true }),
      'NOT_FOUND',
    );
  });
});

describe('MatchService: seller and builder records against the open buyers', () => {
  async function withSeller(overrides: Record<string, unknown> = {}) {
    const { rig, karthik } = await rigWithProperties();
    const seller = rig.requirements.saveChanges({
      values: newBuyerValues({
        party: 'seller',
        name: 'Meena Iyer',
        data: {
          propertyType: 'apartment',
          size: '3bhk',
          askingPrice: { min: 10_000_000, max: 10_000_000 },
          builtUpArea: 1400,
          details: 'East facing, lift and covered car park',
        },
        ...overrides,
      }),
    });
    return { rig, karthik, seller };
  }

  it('lists the buyers whose needs the property fits, with the same ticks and crosses', async () => {
    const { rig, karthik, seller } = await withSeller();
    const view = rig.matches.view({ requirementId: seller.id });
    const card = view.cards.find((c) => c.targetId === karthik.id);
    expect(card).toMatchObject({
      kind: 'requirement',
      party: 'buyer',
      title: 'Karthik Raman',
      met: 5,
      total: 6,
    });
    // The seller's file does not say when the flat is ready.
    expect(card?.needs.find((n) => n.key === 'moveIn')).toMatchObject({ status: 'unknown' });
    expect(card?.line).toContain('3 BHK apartment');
    expect(view.needLines).toEqual([
      { key: 'property', value: '3 BHK apartment' },
      { key: 'askingPrice', value: '₹1 crore' },
      { key: 'area', value: 'Velachery' },
      { key: 'builtUp', value: '1,400 sq ft' },
    ]);
    expect(view.checked).toBeGreaterThan(5);
    expect(view.cards.every((c) => c.kind === 'requirement' && c.targetId !== seller.id)).toBe(true);
  });

  it('leaves out closed buyers and the record itself', async () => {
    const { rig, karthik, seller } = await withSeller();
    rig.requirements.moveStage({ id: karthik.id, stage: 'closed' });
    const view = rig.matches.view({ requirementId: seller.id });
    expect(view.cards.map((c) => c.targetId)).not.toContain(karthik.id);
  });

  it('follows the buyers: a new buyer who fits shows up the next time the screen opens', async () => {
    const { rig, seller } = await withSeller();
    const before = rig.matches.view({ requirementId: seller.id });
    const buyer = rig.requirements.saveChanges({
      values: newBuyerValues({
        name: 'Latha Menon',
        data: { propertyType: 'apartment', size: '3bhk', budget: { min: 9_500_000, max: 10_500_000 } },
      }),
    });
    const after = rig.matches.view({ requirementId: seller.id });
    expect(after.checkedAt > before.checkedAt).toBe(true);
    expect(after.cards.find((c) => c.targetId === buyer.id)).toMatchObject({ met: 3, total: 3 });
  });

  it('works for a builder record too', async () => {
    const { rig, karthik } = await rigWithProperties();
    const builder = rig.requirements.saveChanges({
      values: newBuyerValues({
        party: 'builder',
        name: 'Marudham Homes',
        data: {
          propertyType: 'apartment',
          size: '3bhk',
          priceRange: { min: 9_800_000, max: 10_500_000 },
        },
      }),
    });
    const view = rig.matches.view({ requirementId: builder.id });
    expect(view.needLines.map((l) => l.key)).toEqual(['property', 'priceRange', 'area']);
    expect(view.cards.find((c) => c.targetId === karthik.id)).toBeDefined();
  });
});

describe('MatchService: Plan site visit', () => {
  it('adds a call note and moves a new buyer to Site visit', async () => {
    const { rig } = await rigWithProperties();
    const buyer = rig.requirements.saveChanges({ values: newBuyerValues() });
    expect(buyer.stage).toBe('new');
    const property = rig.cache.listProperties()[0];
    const planned = rig.matches.planSiteVisit({ requirementId: buyer.id, targetId: property?.id });
    expect(planned).toEqual({ requirementId: buyer.id, stageMoved: true });
    const after = rig.cache.get('requirements', buyer.id);
    expect(after).toMatchObject({ stage: 'siteVisit', waitingOn: 'customer' });
    const notes = rig.callNotes.list(buyer.id);
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatchObject({
      callWith: 'buyer',
      body: 'Site visit planned for Marudham Homes, flat 7B.',
    });
  });

  it('does not move a buyer back when they are already at Site visit or further on', async () => {
    const { rig, karthik } = await rigWithProperties();
    expect(karthik.stage).toBe('siteVisit');
    const property = rig.cache.listProperties()[1];
    expect(rig.matches.planSiteVisit({ requirementId: karthik.id, targetId: property?.id })).toMatchObject({
      stageMoved: false,
    });
    const notesBefore = rig.callNotes.list(karthik.id).length;
    rig.requirements.moveStage({ id: karthik.id, stage: 'negotiation' });
    rig.matches.planSiteVisit({ requirementId: karthik.id, targetId: property?.id });
    expect(rig.cache.get('requirements', karthik.id)?.stage).toBe('negotiation');
    expect(rig.callNotes.list(karthik.id)).toHaveLength(notesBefore + 1);
  });

  it('from a seller record, plans the visit for the buyer in the card', async () => {
    const { rig } = await rigWithProperties();
    const seller = rig.requirements.saveChanges({
      values: newBuyerValues({
        party: 'seller',
        name: 'Meena Iyer',
        data: { propertyType: 'apartment', size: '3bhk', askingPrice: { min: 10_000_000, max: 10_000_000 } },
      }),
    });
    const buyer = rig.requirements.saveChanges({ values: newBuyerValues({ name: 'Latha Menon' }) });
    const planned = rig.matches.planSiteVisit({ requirementId: seller.id, targetId: buyer.id });
    expect(planned.requirementId).toBe(buyer.id);
    expect(rig.cache.get('requirements', buyer.id)?.stage).toBe('siteVisit');
    expect(rig.callNotes.list(buyer.id)[0]?.body).toBe('Site visit planned for Meena Iyer.');
    // The seller is not touched.
    expect(rig.cache.get('requirements', seller.id)?.stage).toBe('new');
  });

  it('refuses a match that is not there', async () => {
    const { rig, karthik } = await rigWithProperties();
    failsWith(() => rig.matches.planSiteVisit({ requirementId: karthik.id, targetId: 'gone' }), 'NOT_FOUND');
    failsWith(() => rig.matches.planSiteVisit({ requirementId: karthik.id }), 'VALIDATION');
  });
});

describe('MatchService: Open file', () => {
  const dir = mkdtempSync(join(tmpdir(), 'yogyatha-matches-'));
  const file = join(dir, 'Available flats Dec.xlsx');
  writeFileSync(file, 'x');

  async function rigWith(path: string | undefined, computerId: string) {
    const rig = await makeBackendRig();
    const [p] = buildSampleProperties(rig.ctx.clock());
    rig.cache.replaceProperties(
      [
        {
          ...(p as NonNullable<typeof p>),
          ...(path ? { path } : {}),
          source: { ...(p?.source as NonNullable<typeof p>['source']), computerId },
        },
      ],
      'one',
    );
    return { rig, id: (p as NonNullable<typeof p>).id };
  }

  it('returns the path of a file on this computer', async () => {
    const { rig, id } = await rigWith(file, 'test-pc');
    expect(rig.matches.fileToOpen({ propertyId: id })).toBe(file);
  });

  it('says where the file is when it is on another computer', async () => {
    const { rig, id } = await rigWith(file, 'sample-arun');
    expect(failsWith(() => rig.matches.fileToOpen({ propertyId: id }), 'VALIDATION')).toBe(
      'This file is on Arun K’s PC, not on this computer.',
    );
  });

  it('says so when the file has been moved or deleted, or was never on disk', async () => {
    const gone = await rigWith(join(dir, 'moved.xlsx'), 'test-pc');
    failsWith(() => gone.rig.matches.fileToOpen({ propertyId: gone.id }), 'NOT_FOUND');
    const none = await rigWith(undefined, 'test-pc');
    failsWith(() => none.rig.matches.fileToOpen({ propertyId: none.id }), 'NOT_FOUND');
    failsWith(() => none.rig.matches.fileToOpen({ propertyId: 'unknown' }), 'NOT_FOUND');
  });
});
