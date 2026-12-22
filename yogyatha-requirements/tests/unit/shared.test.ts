import { defaultForms } from '../../src/shared/defaultForms';
import { defaultLists } from '../../src/shared/defaultLists';
import { countFormChanges } from '../../src/shared/formChanges';
import { findExactOption, normaliseText, suggestOptions } from '../../src/shared/matching';
import { buildSampleData } from '../../src/shared/sampleData';
import {
  callNoteSchema,
  formConfigSchema,
  listOptionSchema,
  listRecordSchema,
  requirementSchema,
  userRecordSchema,
} from '../../src/shared/schemas';
import type { ListOptionRecord } from '../../src/shared/types';
import { formatMobile, isValidMapLink, mobileError, normaliseMobile } from '../../src/shared/validation';
import { waitingOnForStage } from '../../src/shared/waitingOn';

describe('mobile numbers', () => {
  it('shows the message from the design for 8 digits', () => {
    expect(mobileError('90030 001')).toBe('This number has only 8 digits. A mobile number needs 10.');
  });
  it('accepts 10 digits with or without spaces', () => {
    expect(mobileError('98400 00112')).toBeNull();
    expect(mobileError('9840000112')).toBeNull();
  });
  it('rejects letters and too many digits', () => {
    expect(mobileError('98400 0011x')).toBe('A mobile number can only have digits.');
    expect(mobileError('984000011234')).toBe('This number has only 12 digits. A mobile number needs 10.');
  });
  it('stores without spaces and shows as 98400 00112', () => {
    expect(normaliseMobile('98400 00112')).toBe('9840000112');
    expect(formatMobile('9840000112')).toBe('98400 00112');
    expect(formatMobile('12345')).toBe('12345');
  });
});

describe('map links', () => {
  it('accepts https links and coordinates, rejects the rest', () => {
    expect(isValidMapLink('https://maps.google.com/?q=12.98,80.21')).toBe(true);
    expect(isValidMapLink('12.9815, 80.2180')).toBe(true);
    expect(isValidMapLink('http://insecure.example')).toBe(false);
    expect(isValidMapLink('javascript:alert(1)')).toBe(false);
    expect(isValidMapLink('95.0, 80.0')).toBe(false);
    expect(isValidMapLink('hello')).toBe(false);
  });
});

const option = (label: string, extra: Partial<ListOptionRecord> = {}): ListOptionRecord => ({
  id: label,
  version: 1,
  createdAt: '',
  updatedAt: '',
  updatedBy: '',
  listKey: 'areas',
  label,
  value: label,
  position: 0,
  status: 'active',
  aliases: [],
  meta: {},
  ...extra,
});

describe('text matching', () => {
  it('ignores case, spaces and dots', () => {
    expect(normaliseText(' T. Nagar ')).toBe('tnagar');
    expect(normaliseText('Anna  Nagar')).toBe(normaliseText('anna nagar'));
  });

  it('puts exact matches first, then prefixes, then matches inside, busiest first', () => {
    const opts = [
      option('Velachery, Chennai'),
      option('Old Velachery'),
      option('Vel'),
      option('Velappanchavadi, Chennai'),
    ];
    const counts: Record<string, number> = {
      'Velachery, Chennai': 23,
      'Velappanchavadi, Chennai': 4,
      'Old Velachery': 9,
      Vel: 0,
    };
    const out = suggestOptions(opts, 'vel', { countOf: (o) => counts[o.label] ?? 0 });
    expect(out.map((s) => s.option.label)).toEqual([
      'Vel',
      'Velachery, Chennai',
      'Velappanchavadi, Chennai',
      'Old Velachery',
    ]);
    expect(out[0]?.exact).toBe(true);
  });

  it('matches aliases such as Tamil spellings, and says so', () => {
    const opts = [option('Velachery, Chennai', { aliases: ['Velachery', 'வேளச்சேரி'] })];
    const out = suggestOptions(opts, 'வேள', { countOf: () => 1 });
    expect(out).toHaveLength(1);
    expect(out[0]?.matchedBy).toBe('alias');
    expect(findExactOption(opts, 'வேளச்சேரி')?.label).toBe('Velachery, Chennai');
    expect(findExactOption(opts, 'Velachery')?.label).toBe('Velachery, Chennai');
  });

  it('skips pending, archived and deleted options and empty input', () => {
    const opts = [
      option('Velachery', { status: 'pending' }),
      option('Vellore', { status: 'archived' }),
      option('Velan', { deletedAt: 'x' }),
    ];
    expect(suggestOptions(opts, 'vel', { countOf: () => 0 })).toEqual([]);
    expect(suggestOptions([option('Adyar')], '   ', { countOf: () => 0 })).toEqual([]);
  });

  it('limits the number of suggestions', () => {
    const opts = Array.from({ length: 20 }, (_, i) => option(`Vel${i}`));
    expect(suggestOptions(opts, 'vel', { limit: 5, countOf: () => 0 })).toHaveLength(5);
  });
});

describe('Waiting on', () => {
  const stage = (value: string, label: string, waitingOn?: string) => ({
    value,
    label,
    meta: waitingOn ? { waitingOn } : {},
  });
  it('follows the default stages', () => {
    expect(waitingOnForStage(stage('new', 'New'))).toBe('team');
    expect(waitingOnForStage(stage('called', 'Called'))).toBe('team');
    expect(waitingOnForStage(stage('siteVisit', 'Site visit'))).toBe('customer');
    expect(waitingOnForStage(stage('negotiation', 'Negotiation'))).toBe('md');
    expect(waitingOnForStage(stage('closed', 'Closed'))).toBe('none');
  });
  it('understands the stage names in docs/07', () => {
    expect(waitingOnForStage(stage('x', 'Called back'))).toBe('team');
    expect(waitingOnForStage(stage('x', 'Details sent'))).toBe('customer');
    expect(waitingOnForStage(stage('x', 'Price'))).toBe('md');
    expect(waitingOnForStage(stage('x', 'Offer'))).toBe('md');
  });
  it('an admin setting on the stage wins, and unknown stages wait on the team', () => {
    expect(waitingOnForStage(stage('new', 'New', 'md'))).toBe('md');
    expect(waitingOnForStage(stage('custom', 'Documents check'))).toBe('team');
    expect(waitingOnForStage(undefined)).toBe('team');
  });
});

describe('default forms', () => {
  for (const party of ['buyer', 'seller', 'builder'] as const) {
    it(`${party}: Name is a locked field right after the party switch, keys are unique, and every list exists`, () => {
      const form = defaultForms[party];
      expect(form.fields[0]).toMatchObject({ key: 'party', input: 'partySwitch' }); // the design starts with "This is for"
      expect(form.fields[1]).toMatchObject({ key: 'name', locked: true, required: true });
      const keys = form.fields.map((f) => f.key);
      expect(new Set(keys).size).toBe(keys.length);
      const listKeys = new Set(defaultLists.map((l) => l.key));
      for (const f of form.fields) {
        if (f.listKey) expect(listKeys.has(f.listKey), `${party}.${f.key} uses list ${f.listKey}`).toBe(true);
        if (f.storeIn === 'column') expect(f.columnName, `${party}.${f.key}`).toBeDefined();
      }
      for (const key of ['party', 'location', 'contact']) {
        expect(form.fields.find((f) => f.key === key)?.locked).toBe(true);
      }
    });
  }

  it('photos are never stored in the record (the Photos table is the only source)', () => {
    for (const form of Object.values(defaultForms)) {
      expect(form.fields.find((f) => f.key === 'photos')?.storeIn).toBe('none');
    }
  });

  it('follows the field lists in docs/01 (labels from the Figma forms)', () => {
    const labels = (p: 'buyer' | 'seller' | 'builder') => defaultForms[p].fields.map((f) => f.label);
    expect(labels('buyer')).toEqual([
      'This is for',
      'Name',
      'Location',
      'GPS URL',
      'Builder',
      'Contact',
      'Alternate contact',
      'Property type',
      'Size',
      'Budget',
      'Details',
      'Photos',
    ]);
    expect(labels('builder')).toEqual([
      'This is for',
      'Builder',
      'Project',
      'Location',
      'GPS URL',
      'Property type',
      'Size',
      'Units left',
      'Price range',
      'Open to',
      'Brochure',
      'Contact',
      'Alternate contact',
      'Photos',
    ]);
    expect(labels('seller')).toContain('Documents');
    expect(defaultForms.builder.fields.find((f) => f.key === 'name')?.input).toBe('autoMatch');
  });
});

describe('default lists', () => {
  it('has a protected first and last stage', () => {
    const stages = defaultLists.find((l) => l.key === 'stages')!.options;
    expect(stages.map((s) => s.label)).toEqual(['New', 'Called', 'Site visit', 'Negotiation', 'Closed']);
    expect(stages.filter((s) => s.meta?.['protected']).map((s) => s.label)).toEqual(['New', 'Closed']);
  });
  it('seeds Areas with Tamil aliases', () => {
    const areas = defaultLists.find((l) => l.key === 'areas')!.options;
    expect(areas.find((a) => a.value === 'velachery')?.aliases).toContain('வேளச்சேரி');
    expect(areas.every((a) => (a.aliases?.length ?? 0) > 0)).toBe(true);
  });
});

describe('sample data', () => {
  const data = buildSampleData();
  it('has 30 requirements that pass the schema, with unique ids and numbers', () => {
    expect(data.requirements).toHaveLength(30);
    data.requirements.forEach((r) => expect(() => requirementSchema.parse(r)).not.toThrow());
    expect(new Set(data.requirements.map((r) => r.id)).size).toBe(30);
    expect(new Set(data.requirements.map((r) => r.number)).size).toBe(30);
  });
  it('every other table passes its schema too', () => {
    data.users.forEach((u) => userRecordSchema.parse(u));
    data.lists.forEach((l) => listRecordSchema.parse(l));
    data.listOptions.forEach((o) => listOptionSchema.parse(o));
    data.forms.forEach((f) => formConfigSchema.parse(f));
    data.callNotes.forEach((n) => callNoteSchema.parse(n));
  });
  it('links to real areas, builders, users and stages', () => {
    const optionIds = new Set(data.listOptions.map((o) => o.id));
    const userIds = new Set(data.users.map((u) => u.id));
    const stages = new Set(data.listOptions.filter((o) => o.listKey === 'stages').map((o) => o.value));
    for (const r of data.requirements) {
      if (r.locationId) expect(optionIds.has(r.locationId)).toBe(true);
      if (r.builderId) expect(optionIds.has(r.builderId)).toBe(true);
      expect(userIds.has(r.handledBy)).toBe(true);
      expect(stages.has(r.stage)).toBe(true);
    }
    for (const n of data.callNotes)
      expect(data.requirements.some((r) => r.id === n.requirementId)).toBe(true);
  });
  it('includes the ten rows from the Requirements screen of the design', () => {
    const numbers = data.requirements.map((r) => r.number);
    for (let n = 143; n <= 152; n++) expect(numbers).toContain(`YR-0${n}`);
    expect(data.requirements.find((r) => r.number === 'YR-0148')).toMatchObject({
      name: 'Karthik Raman',
      party: 'buyer',
      stage: 'siteVisit',
    });
  });
  it('is the same on every run', () => {
    expect(JSON.stringify(buildSampleData())).toBe(JSON.stringify(data));
  });
});

describe('form changes', () => {
  const base = defaultForms.buyer;
  it('is zero without a draft or when nothing changed, whatever the key order', () => {
    expect(countFormChanges(base, null)).toBe(0);
    const same = JSON.parse(JSON.stringify(base)) as typeof base;
    same.fields = same.fields.map((f) => Object.fromEntries(Object.entries(f).reverse()) as typeof f);
    expect(countFormChanges(base, same)).toBe(0);
  });
  it('counts added, removed, edited and reordered fields', () => {
    const draft = structuredClone(base);
    draft.fields.find((f) => f.key === 'details')!.required = true; // edited
    draft.fields.push({
      key: 'x',
      label: 'X',
      input: 'shortText',
      required: false,
      shown: true,
      storeIn: 'data',
    }); // added
    draft.fields = draft.fields.filter((f) => f.key !== 'altContact'); // removed
    expect(countFormChanges(base, draft)).toBe(3);
    const [first, second, ...rest] = draft.fields;
    draft.fields = [second!, first!, ...rest]; // reordered
    expect(countFormChanges(base, draft)).toBe(4);
  });
});
