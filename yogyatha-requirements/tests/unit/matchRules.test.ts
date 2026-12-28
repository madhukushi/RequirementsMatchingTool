import { describe, expect, it } from 'vitest';
import { distanceKm, parseCoordinates } from '../../src/shared/gps';
import { normaliseText } from '../../src/shared/matching';
import {
  buildNeeds,
  compareEvaluations,
  evaluate,
  isListed,
  readDetails,
  type NeedsInput,
} from '../../src/shared/matchRules';
import { featuresIn, hasFeature, type PropertyRow } from '../../src/shared/properties';
import { buildSampleProperties } from '../../src/shared/sampleData';

const lakh = 100_000;
const crore = 10_000_000;
// 28 December 2026, a Monday. Every date in these tests is worked out from here.
const now = new Date('2026-12-28T10:00:00.000Z');
const properties = buildSampleProperties(now);
const byTitle = (title: string): PropertyRow =>
  properties.find((p) => p.title.startsWith(title)) as PropertyRow;

/** A copy of a property without some of its facts, as a file that does not list them. */
function without(p: PropertyRow, ...keys: (keyof PropertyRow)[]): PropertyRow {
  const copy = { ...p };
  for (const k of keys) delete copy[k];
  return copy;
}

const place = (text: string) => ({
  key: normaliseText(text.split(',')[0] ?? text),
  label: text.split(',')[0] ?? text,
});

/** What the Matches screen does for a buyer: check every property, keep the listed ones, put the best first. */
function matchesFor(input: NeedsInput) {
  const needs = buildNeeds(input, now);
  return properties
    .flatMap((p) => {
      const e = evaluate(needs, p, place(p.locationText).key, now);
      return e && isListed(e) ? [{ p, e, title: p.title }] : [];
    })
    .sort(compareEvaluations);
}

const titles = (rows: { title: string }[]) => rows.map((r) => r.title);

describe('the 12-property test set', () => {
  it('has twelve properties with different ids', () => {
    expect(properties).toHaveLength(12);
    expect(new Set(properties.map((p) => p.id)).size).toBe(12);
  });

  it('requirement 1, Karthik Raman (the Figma example): three flats, best first, with the reasons', () => {
    const rows = matchesFor({
      propertyType: 'apartment',
      size: '3bhk',
      budget: { min: 95 * lakh, max: 110 * lakh },
      details:
        'East facing, covered car park and lift. Within 2 km of Velachery station. Wants to move in before April.',
      area: place('Velachery'),
      gps: parseCoordinates('12.9815, 80.2180'),
    });
    expect(titles(rows)).toEqual([
      'Marudham Homes, flat 7B',
      'Marudham Homes, flat 4A',
      'Thaennilam Builders, flat 5C',
    ]);
    expect(rows.map((r) => [r.e.met, r.e.total])).toEqual([
      [6, 6],
      [5, 6],
      [4, 6],
    ]);

    // Flat 7B meets every need.
    expect(rows[0]?.e.needs.map((n) => [n.key, n.status, n.text])).toEqual([
      ['size', 'met', '3 BHK'],
      ['budget', 'met', 'Within budget'],
      ['area', 'met', 'Velachery'],
      ['mustHave', 'met', 'Covered car park and lift'],
      ['prefers', 'met', 'East facing'],
      ['moveIn', 'met', 'Ready in February'],
    ]);
    // Flat 4A faces north, so only that need is a cross.
    expect(rows[1]?.e.needs.filter((n) => n.status !== 'met').map((n) => [n.key, n.status, n.text])).toEqual([
      ['prefers', 'missed', 'North facing'],
    ]);
    // Flat 5C is in Pallikaranai (a computed distance, not a made-up one) and ready in June.
    const far = rows[2]?.e.needs.filter((n) => n.status !== 'met') ?? [];
    expect(far.map((n) => [n.key, n.status])).toEqual([
      ['area', 'missed'],
      ['moveIn', 'missed'],
    ]);
    expect(far[0]?.text).toMatch(/^Pallikaranai, \d\.\d km away \(limit 2 km\)$/);
    expect(far[1]?.text).toBe('Ready in June');
  });

  it('requirement 2, a villa buyer: one villa fits all five needs, and a close villa is left out', () => {
    const rows = matchesFor({
      propertyType: 'villa',
      size: '4bhk',
      budget: { min: 300 * lakh, max: 350 * lakh },
      details: 'Gated community and security. Prefers east facing.',
      area: place('Injambakkam'),
      gps: parseCoordinates('12.9200, 80.2510'),
    });
    expect(titles(rows)).toEqual(['Greenfield Gardens, villa 12']);
    expect([rows[0]?.e.met, rows[0]?.e.total]).toEqual([5, 5]);

    // Casa Verde is 2.7 km away, inside the default 3 km, but it fails the budget, the amenities and the facing.
    const casa = evaluate(
      buildNeeds(
        {
          propertyType: 'villa',
          size: '4bhk',
          budget: { min: 300 * lakh, max: 350 * lakh },
          details: 'Gated community and security. Prefers east facing.',
          area: place('Injambakkam'),
          gps: parseCoordinates('12.9200, 80.2510'),
        },
        now,
      ),
      byTitle('Casa Verde'),
      'thoraipakkam',
      now,
    );
    expect(casa?.needs.map((n) => [n.key, n.status])).toEqual([
      ['size', 'near'],
      ['budget', 'missed'],
      ['area', 'met'],
      ['mustHave', 'missed'],
      ['prefers', 'missed'],
    ]);
    expect(casa?.needs[2]?.text).toMatch(/^Thoraipakkam, 2\.\d km away$/);
    expect(casa?.needs[3]?.text).toBe('Gated community not listed');
  });

  it('requirement 3, land: only the plot with 3 grounds in budget fits, a near size is not enough', () => {
    const rows = matchesFor({
      propertyType: 'land',
      size: '3grounds',
      budget: { min: 140 * lakh, max: 170 * lakh },
      area: place('Sholinganallur'),
    });
    expect(titles(rows)).toEqual(['Plot 18, Sholinganallur']);
    expect([rows[0]?.e.met, rows[0]?.e.total]).toEqual([3, 3]);
  });

  it('requirement 4, a 2 BHK flat: lists two, a near size ranks above a farther area', () => {
    const rows = matchesFor({
      propertyType: 'apartment',
      size: '2bhk',
      budget: { min: 85 * lakh, max: 100 * lakh },
      area: place('Velachery'),
    });
    expect(titles(rows)).toEqual(['Marudham Homes, flat 4A', 'Orchid Residency, flat 6B']);
    // Orchid is in Medavakkam and no distance can be worked out without coordinates on both sides.
    const orchid = rows[1]?.e.needs.find((n) => n.key === 'area');
    expect(orchid).toEqual({
      key: 'area',
      status: 'missed',
      text: 'Medavakkam, not Velachery. Distance not checked',
    });
  });

  it('requirement 5, nothing fits: the list is empty', () => {
    const rows = matchesFor({
      propertyType: 'apartment',
      size: '4bhk',
      budget: { min: 400 * lakh, max: 500 * lakh },
      area: place('Velachery'),
    });
    expect(rows).toEqual([]);
  });

  it('never lists a property of another type', () => {
    const needs = buildNeeds({ propertyType: 'land', budget: { min: 0, max: 10 * crore } }, now);
    expect(evaluate(needs, byTitle('Marudham Homes, flat 7B'), 'velachery', now)).toBeNull();
  });
});

describe('each need', () => {
  const base = byTitle('Marudham Homes, flat 7B');
  const budgetOf = (priceMin: number, max = 100 * lakh) =>
    evaluate(
      buildNeeds({ budget: { min: 80 * lakh, max } }, now),
      { ...base, priceMin, priceMax: priceMin },
      undefined,
      now,
    )?.needs[0];

  it('budget: between min and max is met, up to 5% over is near, more is missed, below is missed', () => {
    expect(budgetOf(100 * lakh)).toMatchObject({ status: 'met', text: 'Within budget' });
    expect(budgetOf(105 * lakh)).toMatchObject({ status: 'near', text: '₹1.05 crore, 5% over budget' });
    expect(budgetOf(105.1 * lakh)).toMatchObject({ status: 'missed', text: '₹1.05 crore, over budget' });
    expect(budgetOf(70 * lakh)).toMatchObject({ status: 'missed', text: '₹70 lakh, below the budget' });
  });

  it('budget: a price range counts when it overlaps, and a missing price is "not listed"', () => {
    const range = evaluate(
      buildNeeds({ budget: { min: 80 * lakh, max: 100 * lakh } }, now),
      { ...base, priceMin: 90 * lakh, priceMax: 120 * lakh },
      undefined,
      now,
    );
    expect(range?.needs[0]?.status).toBe('met');
    const unknown = evaluate(
      buildNeeds({ budget: { min: 1, max: 2 } }, now),
      without(base, 'priceMin', 'priceMax'),
      undefined,
      now,
    );
    expect(unknown?.needs[0]).toEqual({ key: 'budget', status: 'unknown', text: 'Price not listed' });
    expect([unknown?.met, unknown?.unknown]).toEqual([0, 1]);
  });

  it('size: equal is met, one off is near, more is missed, and "4 grounds or more" accepts bigger plots', () => {
    const sizeOf = (size: string, p: Partial<PropertyRow>) =>
      evaluate(buildNeeds({ size }, now), { ...without(base, 'bedrooms'), ...p }, undefined, now)?.needs[0];
    expect(sizeOf('3bhk', { bedrooms: 3 })?.status).toBe('met');
    expect(sizeOf('3bhk', { bedrooms: 2 })).toMatchObject({
      status: 'near',
      text: '2 BHK, one less than needed',
    });
    expect(sizeOf('3bhk', { bedrooms: 4 })).toMatchObject({
      status: 'near',
      text: '4 BHK, one more than needed',
    });
    expect(sizeOf('3bhk', { bedrooms: 1 })?.status).toBe('missed');
    expect(sizeOf('4grounds', { grounds: 6 })?.status).toBe('met');
    expect(sizeOf('3grounds', { grounds: 6 })?.status).toBe('missed');
    expect(sizeOf('3bhk', {})).toEqual({ key: 'size', status: 'unknown', text: 'Size not listed' });
  });

  it('area: the same area, or inside the distance when both have coordinates', () => {
    const areaOf = (radiusText: string, p: Partial<PropertyRow>, areaKey = 'adyar') =>
      evaluate(
        buildNeeds(
          { area: place('Velachery'), gps: { lat: 12.9815, lng: 80.218 }, details: radiusText },
          now,
        ),
        { ...without(base, 'lat', 'lng'), ...p },
        areaKey,
        now,
      )?.needs[0];
    expect(areaOf('', { locationText: 'Velachery, Chennai' }, 'velachery')?.status).toBe('met');
    // Adyar is about 5 km from the Velachery point.
    expect(areaOf('Within 6 km', { locationText: 'Adyar, Chennai', lat: 13.0067, lng: 80.257 })?.status).toBe(
      'met',
    );
    expect(areaOf('Within 2 km', { locationText: 'Adyar, Chennai', lat: 13.0067, lng: 80.257 })?.status).toBe(
      'missed',
    );
    expect(areaOf('', { locationText: '' })?.status).toBe('unknown');
  });

  it('must have: every item is needed, a covered car park also counts as a car park, no list is "not listed"', () => {
    const must = (details: string, features?: string[]) =>
      evaluate(
        buildNeeds({ details }, now),
        { ...without(base, 'features'), ...(features ? { features } : {}) },
        undefined,
        now,
      )?.needs[0];
    expect(must('Needs a lift and car park', ['lift', 'covered car park'])).toEqual({
      key: 'mustHave',
      status: 'met',
      text: 'Lift and car park',
    });
    expect(must('Needs a covered car park', ['lift', 'car park'])).toEqual({
      key: 'mustHave',
      status: 'missed',
      text: 'Covered car park not listed',
    });
    expect(must('Needs a lift', undefined)).toEqual({
      key: 'mustHave',
      status: 'unknown',
      text: 'Features not listed',
    });
  });

  it('prefers: facing and floor are checked from the property, and "higher floor" starts at the 5th', () => {
    const prefers = (details: string, p: Partial<PropertyRow>) =>
      evaluate(buildNeeds({ details }, now), { ...without(base, 'facing', 'floor'), ...p }, undefined, now)
        ?.needs[0];
    expect(prefers('East facing, higher floor', { facing: 'east', floor: 7 })).toEqual({
      key: 'prefers',
      status: 'met',
      text: 'East facing, 7th floor',
    });
    expect(prefers('Higher floor', { floor: 4 })).toMatchObject({ status: 'missed', text: '4th floor' });
    expect(prefers('Higher floor', { floor: 5 })?.status).toBe('met');
    expect(prefers('Ground floor please', { floor: 0 })).toMatchObject({
      status: 'met',
      text: 'Ground floor',
    });
    expect(prefers('East facing', {})).toEqual({
      key: 'prefers',
      status: 'unknown',
      text: 'Facing not listed',
    });
  });

  it('move in: ready on or before the last day is met, later is missed, no date is "not listed"', () => {
    const moveIn = (details: string, readyFrom?: string) => {
      return evaluate(
        buildNeeds({ details }, now),
        { ...without(base, 'readyFrom'), ...(readyFrom ? { readyFrom } : {}) },
        undefined,
        now,
      )?.needs[0];
    };
    expect(moveIn('Before April', '2027-03-01')).toMatchObject({ status: 'met', text: 'Ready in March' });
    expect(moveIn('Before April', '2027-04-01')).toMatchObject({ status: 'missed', text: 'Ready in April' });
    expect(moveIn('By April', '2027-04-01')?.status).toBe('met');
    expect(moveIn('Before April', '2026-11-01')).toMatchObject({ status: 'met', text: 'Ready now' });
    expect(moveIn('Before April', '2029-02-01')).toMatchObject({
      status: 'missed',
      text: 'Ready in February 2029',
    });
    expect(moveIn('Before April')).toEqual({
      key: 'moveIn',
      status: 'unknown',
      text: 'Ready date not listed',
    });
  });

  it('a need the requirement does not state is not checked', () => {
    const e = evaluate(buildNeeds({ propertyType: 'apartment' }, now), base, undefined, now);
    expect(e).toMatchObject({ needs: [], met: 0, unknown: 0, total: 0 });
    expect(e && isListed(e)).toBe(false);
  });

  it('listed means more than half of the needs the file can answer, and at least two of them', () => {
    const at = (met: number, total: number, unknown = 0) =>
      isListed({ needs: [], met, near: 0, unknown, total, priceGap: 0 });
    expect([at(4, 6), at(3, 6), at(2, 3), at(1, 3), at(1, 1), at(0, 0)]).toEqual([
      true,
      false,
      true,
      false,
      true,
      false,
    ]);
    // Three needs met and three not listed in the file: nothing was ticked wrongly, so it is listed.
    // One need met out of one that could be checked is still too little to list. Two of three is enough.
    expect([at(3, 6, 3), at(1, 6, 5), at(2, 6, 3)]).toEqual([true, false, true]);
  });
});

describe('reading the Details text', () => {
  it('reads the Karthik Raman example', () => {
    expect(
      readDetails(
        'East facing, covered car park and lift. Within 2 km of Velachery station. Wants to move in before April.',
        now,
      ),
    ).toEqual({
      mustHave: ['covered car park', 'lift'],
      prefers: ['east facing'],
      radiusKm: 2,
      radiusStated: true,
      moveIn: { by: '2027-03-31', label: 'Before April' },
    });
  });

  it('turns amenities into preferences after "prefers", and facing into a must after "must"', () => {
    expect(readDetails('Needs a lift, prefers east facing', now)).toMatchObject({
      mustHave: ['lift'],
      prefers: ['east facing'],
    });
    expect(readDetails('Ideally a car park and gym', now)).toMatchObject({
      mustHave: [],
      prefers: ['car park', 'gym'],
    });
    expect(readDetails('Must be north facing', now)).toMatchObject({
      mustHave: ['north facing'],
      prefers: [],
    });
    expect(
      readDetails('Prefers a higher floor. Bank loan approved, so he can book quickly.', now),
    ).toMatchObject({
      mustHave: [],
      prefers: ['higher floor'],
    });
  });

  it('uses 3 km when no distance is given, and says it was not stated', () => {
    expect(readDetails('Wants a lift', now)).toMatchObject({ radiusKm: 3, radiusStated: false });
    expect(readDetails('within 1.5 km of the school', now)).toMatchObject({
      radiusKm: 1.5,
      radiusStated: true,
    });
  });

  it('reads move-in dates: months roll to next year, "within N months", and "immediately"', () => {
    const when = (text: string) => readDetails(text, now).moveIn;
    expect(when('in December')).toEqual({ by: '2026-12-31', label: 'In December' });
    expect(when('Before January')).toEqual({ by: '2026-12-31', label: 'Before January' });
    expect(when('by June')).toEqual({ by: '2027-06-30', label: 'By June' });
    expect(when('Needs it within 3 months')).toEqual({ by: '2027-03-28', label: 'Within 3 months' });
    expect(when('Ready to move')).toEqual({ by: '2026-12-28', label: 'Immediately' });
    expect(when('Wants a lift')).toBeUndefined();
    // "within 2 km" is a distance, not a number of months.
    expect(when('within 2 km')).toBeUndefined();
  });

  it('finds amenities by their usual words', () => {
    expect(featuresIn('Lift, covered parking, 24x7 security, swimming pool and a gym')).toEqual([
      'covered car park',
      'lift',
      'security',
      'gym',
      'swimming pool',
    ]);
    expect(featuresIn('car parking')).toEqual(['car park']);
    expect(hasFeature(['covered car park'], 'car park')).toBe(true);
    expect(hasFeature(['car park'], 'covered car park')).toBe(false);
  });
});

describe('coordinates', () => {
  it('reads typed numbers and Google Maps links', () => {
    const velachery = { lat: 12.9815, lng: 80.218 };
    expect(parseCoordinates('12.9815, 80.2180')).toEqual(velachery);
    expect(parseCoordinates('https://www.google.com/maps/@12.9815,80.2180,17z')).toEqual(velachery);
    expect(parseCoordinates('https://www.google.com/maps/place/X/data=!3d12.9815!4d80.2180')).toEqual(
      velachery,
    );
    expect(parseCoordinates('https://maps.google.com/?q=12.9815,80.2180')).toEqual(velachery);
  });

  it('does not guess', () => {
    expect(parseCoordinates('Velachery')).toBeNull();
    expect(parseCoordinates('')).toBeNull();
    expect(parseCoordinates(undefined)).toBeNull();
    expect(parseCoordinates('123.4, 80.2')).toBeNull();
  });

  it('measures straight-line distance', () => {
    expect(distanceKm({ lat: 12.9815, lng: 80.218 }, { lat: 12.9815, lng: 80.218 })).toBe(0);
    // One degree of latitude is about 111 km.
    expect(distanceKm({ lat: 12, lng: 80 }, { lat: 13, lng: 80 })).toBeCloseTo(111.2, 0);
  });
});
