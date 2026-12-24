import { defaultForms } from '../../src/shared/defaultForms';
import { formatPrice, parsePrice } from '../../src/shared/price';
import { mapUrl } from '../../src/shared/validation';
import {
  editableFields,
  stateFromValues,
  tidy,
  toRows,
  toValues,
  validateForm,
} from '../../src/renderer/forms/formModel';

const header = { stage: 'new', handledBy: 'u-priya', waitingOn: 'team' as const, followUpOn: '' };

describe('price ranges', () => {
  it('reads the ways people type prices', () => {
    expect(parsePrice('95L to 1.1cr')).toEqual({ min: 9_500_000, max: 11_000_000 });
    expect(parsePrice('₹95 lakh to ₹1.1 crore')).toEqual({ min: 9_500_000, max: 11_000_000 });
    expect(parsePrice('95-110 lakh')).toEqual({ min: 9_500_000, max: 11_000_000 });
    expect(parsePrice('2.4 crore')).toEqual({ min: 24_000_000, max: 24_000_000 });
    expect(parsePrice('Asking ₹2.4 crore')).toEqual({ min: 24_000_000, max: 24_000_000 });
    expect(parsePrice('1,20,00,000')).toEqual({ min: 12_000_000, max: 12_000_000 });
    expect(parsePrice('')).toBeUndefined();
  });

  it('refuses text it cannot read, and numbers with no unit that are too small to be rupees', () => {
    expect(parsePrice('cheap')).toBeNull();
    expect(parsePrice('95')).toBeNull();
    expect(parsePrice('95 apples')).toBeNull();
  });

  it('shows ₹95 lakh to ₹1.1 crore, and one amount when both ends are equal', () => {
    expect(formatPrice({ min: 9_500_000, max: 11_000_000 })).toBe('₹95 lakh to ₹1.1 crore');
    expect(formatPrice({ min: 24_000_000, max: 24_000_000 })).toBe('₹2.4 crore');
    expect(formatPrice({ min: 98_00_000, max: 1_05_00_000 })).toBe('₹98 lakh to ₹1.05 crore');
  });

  it('reads back what it shows', () => {
    const value = { min: 9_800_000, max: 10_500_000 };
    expect(parsePrice(formatPrice(value))).toEqual(value);
  });
});

describe('map links', () => {
  it('opens coordinates and https links, and nothing else', () => {
    expect(mapUrl('12.9815, 80.2180')).toBe(
      'https://www.google.com/maps/search/?api=1&query=12.9815,80.2180',
    );
    expect(mapUrl('https://maps.app.goo.gl/abc')).toBe('https://maps.app.goo.gl/abc');
    expect(mapUrl('javascript:alert(1)')).toBeNull();
    expect(mapUrl('http://insecure.example')).toBeNull();
    expect(mapUrl('999, 80')).toBeNull();
  });
});

describe('form model', () => {
  const buyer = defaultForms.buyer;

  it('groups type, size and budget into one Requirement row', () => {
    const rows = toRows(editableFields(buyer));
    const requirement = rows.find((r) => r.label === 'Requirement');
    expect(requirement?.fields.map((f) => f.key)).toEqual(['propertyType', 'size', 'budget']);
  });

  it('shows saved values the way the design does', () => {
    const state = stateFromValues(defaultForms.seller, {
      party: 'seller',
      name: 'Lakshmi',
      contact: '9840000125',
      data: {
        askingPrice: { min: 24_000_000, max: 24_000_000 },
        landArea: 2400,
        documents: ['patta'],
      },
    });
    expect(state['contact']).toBe('98400 00125');
    expect(state['askingPrice']).toBe('₹2.4 crore');
    expect(state['landArea']).toBe('2,400');
    expect(state['documents']).toEqual(['patta']);
  });

  it('keeps a saved price exactly as saved when the person did not touch it', () => {
    const odd = { min: 9_555_555, max: 11_000_000 }; // shows rounded as ₹95.56 lakh
    const base = { party: 'buyer' as const, name: 'A', contact: '9840000112', data: { budget: odd } };
    const initial = stateFromValues(buyer, base);
    const out = toValues(buyer, 'buyer', initial, initial, base, header);
    expect(out.data?.['budget']).toEqual(odd);
    const edited = toValues(buyer, 'buyer', { ...initial, budget: '₹1 crore' }, initial, base, header);
    expect(edited.data?.['budget']).toEqual({ min: 10_000_000, max: 10_000_000 });
  });

  it('keeps data from hidden fields and from the other parties', () => {
    const base = {
      party: 'buyer' as const,
      name: 'A',
      contact: '9840000112',
      data: { legacyNote: 'keep me' },
    };
    const initial = stateFromValues(buyer, base);
    expect(toValues(buyer, 'buyer', initial, initial, base, header).data?.['legacyNote']).toBe('keep me');
  });

  it('takes the builder name from the Builder row and leaves builderText out', () => {
    const form = defaultForms.builder;
    const base = {
      party: 'builder' as const,
      name: 'Marudham Homes',
      locationText: 'Velachery',
      contact: '9003000141',
    };
    const state = stateFromValues(form, base);
    const out = toValues(form, 'builder', state, state, base, header);
    expect(out.name).toBe('Marudham Homes');
    expect(out.builderText).toBeUndefined();
  });

  it('checks required fields, mobile numbers, map links and numbers', () => {
    const empty = stateFromValues(buyer, { party: 'buyer', data: {} });
    const errors = validateForm(buyer, empty);
    expect(errors['name']).toBe('Name is required');
    expect(errors['location']).toBe('Location is required');
    expect(errors['contact']).toBe('Contact is required');
    expect(errors['propertyType']).toBe('Property type is required');
    expect(errors['budget']).toBe('Budget is required');
    expect(errors['altContact']).toBeUndefined();

    const bad = validateForm(buyer, {
      ...empty,
      contact: '90030 001',
      gpsUrl: 'not a link',
      budget: 'cheap',
    });
    expect(bad['contact']).toBe('This number has only 8 digits. A mobile number needs 10.');
    expect(bad['gpsUrl']).toBe('Enter a map link or coordinates like 12.98, 80.21');
    expect(bad['budget']).toMatch(/lakh/);

    const seller = defaultForms.seller;
    const sellerState = { ...stateFromValues(seller, { party: 'seller', data: {} }), landArea: 'big' };
    expect(validateForm(seller, sellerState)['landArea']).toBe('Enter a number');
  });

  it('tidies what was typed when the person leaves the field', () => {
    const field = (key: string) => buyer.fields.find((f) => f.key === key)!;
    expect(tidy(field('contact'), '9840012345')).toBe('98400 12345');
    expect(tidy(field('contact'), '98400')).toBe('98400');
    expect(tidy(field('budget'), '95L to 1.1cr')).toBe('₹95 lakh to ₹1.1 crore');
    expect(tidy(field('name'), '  Rajesh ')).toBe('Rajesh');
  });
});
