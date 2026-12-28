// Sample content for demo mode and tests. Names, areas and builders come from the Figma design.
// None of this is real data. Do not ship it in a production build (the main process loads it only in demo mode).
import type { StoredProperty } from './properties';
import { buildFormRecords, buildListRecords } from './seedRecords';
import type { CallNote, ListOptionRecord, Party, Requirement, UserRecord } from './types';

/** A valid ULID-shaped id that is the same on every run. */
export const sampleId = (kind: number, n: number): string =>
  `01J0${String(kind * 1_000_000 + n).padStart(22, '0')}`;

const lakh = 100_000;
const crore = 10_000_000;

export const sampleUsers: UserRecord[] = [
  { key: 'priya', name: 'Priya S', team: 'Sales team', role: 'staff' as const },
  { key: 'arun', name: 'Arun K', team: 'Sales team', role: 'staff' as const },
  { key: 'divya', name: 'Divya M', team: 'Sales team', role: 'staff' as const },
  { key: 'admin', name: 'Admin', team: 'Managing director', role: 'admin' as const },
].map((u) => ({
  id: `u-${u.key}`,
  version: 1,
  createdAt: '2026-11-01T04:00:00.000Z',
  updatedAt: '2026-11-01T04:00:00.000Z',
  updatedBy: 'u-admin',
  name: u.name,
  team: u.team,
  role: u.role,
  email: `${u.key}@example.com`,
  active: true,
}));

type Area = string;
type Stage = 'new' | 'called' | 'siteVisit' | 'negotiation' | 'closed';
type By = 'priya' | 'arun' | 'divya';

interface Row {
  n: number;
  party: Party;
  name: string;
  area: Area;
  stage: Stage;
  by: By;
  added: string; // day of December 2026
  addedBy?: By;
  contact?: string;
  alt?: string;
  builder?: string;
  data: Record<string, unknown>;
}

const price = (minL: number, maxL: number) => ({ min: minL * lakh, max: maxL * lakh });

const rows: Row[] = [
  // The ten rows shown on the Requirements screen of the design.
  {
    n: 152,
    party: 'seller',
    name: 'Lakshmi Narayanan',
    area: 'injambakkam',
    stage: 'new',
    by: 'arun',
    added: '16',
    contact: '9840000125',
    alt: '9444000131',
    data: {
      propertyType: 'villa',
      size: '4bhk',
      askingPrice: { min: 2.4 * crore, max: 2.4 * crore },
      landArea: 2400,
      builtUpArea: 3100,
      documents: ['titleDeed', 'patta', 'ec'],
      details: 'Corner plot, house is 5 years old. Owner wants to close the sale before March.',
      gpsUrl: '12.9200, 80.2510',
    },
  },
  {
    n: 151,
    party: 'builder',
    name: 'Marudham Homes',
    area: 'velachery',
    stage: 'called',
    by: 'priya',
    added: '10',
    contact: '9003000141',
    alt: '9841000146',
    data: {
      project: 'Marudham Lake View',
      propertyType: 'apartment',
      size: '3bhk',
      unitsLeft: 2,
      priceRange: price(98, 105),
      openTo: ['sellingFlats', 'bulkBooking'],
      brochure: { name: 'Lake View brochure.pdf', type: 'PDF' },
      details: 'Two 3 BHK flats left, ready to occupy',
      gpsUrl: '12.9815, 80.2180',
    },
  },
  {
    n: 150,
    party: 'buyer',
    name: 'Farida Begum',
    area: 'medavakkam',
    stage: 'called',
    by: 'priya',
    added: '12',
    contact: '9003000156',
    data: {
      propertyType: 'apartment',
      size: '2bhk',
      budget: price(50, 70),
      details: '2 BHK apartment, up to ₹70 lakh',
    },
  },
  {
    n: 149,
    party: 'seller',
    name: 'Joseph Antony',
    area: 'sholinganallur',
    stage: 'negotiation',
    by: 'arun',
    added: '11',
    contact: '9840000163',
    data: {
      propertyType: 'land',
      size: '3grounds',
      askingPrice: price(150, 180),
      documents: ['titleDeed'],
      details: 'Land, 3 grounds, clear title',
    },
  },
  {
    n: 148,
    party: 'buyer',
    name: 'Karthik Raman',
    area: 'velachery',
    stage: 'siteVisit',
    by: 'priya',
    added: '18',
    addedBy: 'priya',
    contact: '9840000112',
    alt: '9003000178',
    builder: 'Marudham Homes',
    data: {
      propertyType: 'apartment',
      size: '3bhk',
      budget: price(95, 110),
      details:
        'East facing, covered car park and lift. Within 2 km of Velachery station. Wants to move in before April.',
      gpsUrl: '12.9815, 80.2180',
    },
  },
  {
    n: 147,
    party: 'builder',
    name: 'Kurinji Constructions',
    area: 'perungudi',
    stage: 'siteVisit',
    by: 'arun',
    added: '9',
    contact: '9840000170',
    data: {
      propertyType: 'land',
      size: '4grounds',
      openTo: ['jointVenture'],
      details: 'Wants land for joint venture, 4 to 8 grounds',
    },
  },
  {
    n: 146,
    party: 'buyer',
    name: 'Meena Sundaram',
    area: 'thoraipakkam',
    stage: 'new',
    by: 'divya',
    added: '19',
    contact: '9003000184',
    data: {
      propertyType: 'villa',
      size: '3bhk',
      budget: price(120, 150),
      details: 'Villa, 3 bedrooms, gated community',
    },
  },
  {
    n: 145,
    party: 'seller',
    name: 'Senthil Kumar',
    area: 'adambakkam',
    stage: 'siteVisit',
    by: 'priya',
    added: '8',
    contact: '9840000191',
    data: {
      propertyType: 'apartment',
      size: '2bhk',
      askingPrice: price(68, 72),
      documents: ['titleDeed', 'patta'],
      details: '2 BHK apartment, 5 years old',
    },
  },
  {
    n: 144,
    party: 'buyer',
    name: 'Anitha George',
    area: 'tambaram',
    stage: 'closed',
    by: 'divya',
    added: '2',
    contact: '9003000203',
    data: {
      propertyType: 'land',
      size: '1ground',
      budget: price(60, 80),
      details: 'Land, 1 ground, near main road',
    },
  },
  {
    n: 143,
    party: 'builder',
    name: 'Thaennilam Builders',
    area: 'pallikaranai',
    stage: 'called',
    by: 'priya',
    added: '7',
    contact: '9840000218',
    data: {
      propertyType: 'apartment',
      size: '2bhk',
      unitsLeft: 48,
      priceRange: price(60, 90),
      openTo: ['sellingFlats'],
      details: 'New launch, 48 apartments',
    },
  },
  // Twenty more, so the list, filters and board have something to show.
  {
    n: 142,
    party: 'buyer',
    name: 'Ramesh Babu',
    area: 'adyar',
    stage: 'new',
    by: 'arun',
    added: '20',
    data: { propertyType: 'apartment', size: '3bhk', budget: price(110, 140) },
  },
  {
    n: 141,
    party: 'buyer',
    name: 'Sangeetha Rao',
    area: 'velachery',
    stage: 'called',
    by: 'divya',
    added: '17',
    data: {
      propertyType: 'apartment',
      size: '2bhk',
      budget: price(70, 90),
      details: 'Needs a school nearby',
    },
  },
  {
    n: 140,
    party: 'seller',
    name: 'Vijay Anand',
    area: 'velachery',
    stage: 'new',
    by: 'priya',
    added: '21',
    data: {
      propertyType: 'apartment',
      size: '3bhk',
      askingPrice: price(105, 110),
      documents: ['titleDeed', 'ec'],
    },
  },
  {
    n: 139,
    party: 'buyer',
    name: 'Priyanka Das',
    area: 'anna nagar',
    stage: 'siteVisit',
    by: 'arun',
    added: '14',
    data: { propertyType: 'villa', size: '4bhk', budget: price(250, 320) },
  },
  {
    n: 138,
    party: 'seller',
    name: 'Suresh Kumar',
    area: 'porur',
    stage: 'called',
    by: 'divya',
    added: '13',
    data: {
      propertyType: 'land',
      size: '2grounds',
      askingPrice: price(90, 100),
      documents: ['titleDeed', 'patta', 'approvedPlan'],
    },
  },
  {
    n: 137,
    party: 'buyer',
    name: 'Nithya Raman',
    area: 'velappanchavadi',
    stage: 'new',
    by: 'priya',
    added: '21',
    data: { propertyType: 'apartment', size: '2bhk', budget: price(55, 65) },
  },
  {
    n: 136,
    party: 'builder',
    name: 'Marina Bay Builders',
    area: 'sholinganallur',
    stage: 'negotiation',
    by: 'arun',
    added: '6',
    data: {
      propertyType: 'apartment',
      size: '3bhk',
      unitsLeft: 12,
      priceRange: price(130, 160),
      openTo: ['sellingFlats', 'bulkBooking'],
    },
  },
  {
    n: 135,
    party: 'buyer',
    name: 'Gopal Krishnan',
    area: 'tambaram',
    stage: 'called',
    by: 'divya',
    added: '15',
    data: { propertyType: 'land', size: '2grounds', budget: price(70, 95) },
  },
  {
    n: 134,
    party: 'seller',
    name: 'Revathi Menon',
    area: 'adyar',
    stage: 'negotiation',
    by: 'priya',
    added: '5',
    data: {
      propertyType: 'villa',
      size: '4bhk',
      askingPrice: { min: 4.2 * crore, max: 4.2 * crore },
      landArea: 3600,
      builtUpArea: 4200,
    },
  },
  {
    n: 133,
    party: 'buyer',
    name: 'Imran Sheikh',
    area: 'medavakkam',
    stage: 'siteVisit',
    by: 'arun',
    added: '12',
    data: { propertyType: 'apartment', size: '3bhk', budget: price(85, 100) },
  },
  {
    n: 132,
    party: 'builder',
    name: 'Marutham Constructions',
    area: 'perungudi',
    stage: 'called',
    by: 'divya',
    added: '4',
    data: {
      propertyType: 'apartment',
      size: '2bhk',
      unitsLeft: 20,
      priceRange: price(65, 80),
      openTo: ['jointVenture'],
    },
  },
  {
    n: 131,
    party: 'buyer',
    name: 'Deepa Lakshmi',
    area: 'pallikaranai',
    stage: 'new',
    by: 'priya',
    added: '22',
    data: { propertyType: 'apartment', size: '1bhk', budget: price(35, 45) },
  },
  {
    n: 130,
    party: 'seller',
    name: 'Mohan Raj',
    area: 'vellore',
    stage: 'new',
    by: 'arun',
    added: '3',
    data: { propertyType: 'land', size: '4grounds', askingPrice: price(60, 70) },
  },
  {
    n: 129,
    party: 'buyer',
    name: 'Kavitha Suresh',
    area: 'velachery',
    stage: 'closed',
    by: 'divya',
    added: '1',
    data: { propertyType: 'apartment', size: '2bhk', budget: price(72, 85) },
  },
  {
    n: 128,
    party: 'buyer',
    name: 'Arjun Nair',
    area: 'injambakkam',
    stage: 'called',
    by: 'priya',
    added: '16',
    data: { propertyType: 'villa', size: '3bhk', budget: price(180, 220) },
  },
  {
    n: 127,
    party: 'seller',
    name: 'Lalitha Devi',
    area: 'thoraipakkam',
    stage: 'siteVisit',
    by: 'divya',
    added: '10',
    data: { propertyType: 'apartment', size: '3bhk', askingPrice: price(98, 104) },
  },
  {
    n: 126,
    party: 'buyer',
    name: 'Balaji Ganesan',
    area: 'sholinganallur',
    stage: 'negotiation',
    by: 'arun',
    added: '7',
    data: { propertyType: 'apartment', size: '3bhk', budget: price(120, 135) },
  },
  {
    n: 125,
    party: 'builder',
    name: 'Pon Vayal Builders',
    area: 'porur',
    stage: 'new',
    by: 'priya',
    added: '20',
    data: { propertyType: 'villa', size: '3bhk', unitsLeft: 6, priceRange: price(140, 170) },
  },
  {
    n: 124,
    party: 'buyer',
    name: 'Shanthi Mohan',
    area: 'adambakkam',
    stage: 'called',
    by: 'divya',
    added: '18',
    data: { propertyType: 'apartment', size: '2bhk', budget: price(60, 75) },
  },
  {
    n: 123,
    party: 'seller',
    name: 'Dinesh Kumar',
    area: 'anna nagar',
    stage: 'closed',
    by: 'arun',
    added: '2',
    data: { propertyType: 'apartment', size: '3bhk', askingPrice: price(150, 160) },
  },
];

const builderProjects: Record<string, string[]> = {
  'Marudham Homes': ['Marudham Lake View', 'Marudham Greens', 'Marudham Heights', 'Marudham Courtyard'],
  'Marina Bay Builders': ['Marina Bay Residency'],
  'Marutham Constructions': ['Marutham Gardens', 'Marutham Square'],
  'Kurinji Constructions': ['Kurinji Park', 'Kurinji Towers', 'Kurinji Villas'],
  'Thaennilam Builders': ['Thaennilam Skyline', 'Thaennilam Court'],
};

export interface SampleData {
  users: UserRecord[];
  lists: ReturnType<typeof buildListRecords>['lists'];
  listOptions: ListOptionRecord[];
  forms: ReturnType<typeof buildFormRecords>;
  requirements: Requirement[];
  callNotes: CallNote[];
}

export function buildSampleData(): SampleData {
  const stamp = { now: '2026-11-01T04:00:00.000Z', by: 'u-admin' };
  let listCount = 0;
  let optionCount = 0;
  let formCount = 0;
  const { lists, options } = buildListRecords(
    (kind) => (kind === 'list' ? sampleId(2, ++listCount) : sampleId(3, ++optionCount)),
    stamp,
  );

  // Registered builders, with their projects (shown as "4 projects" in the design).
  Object.entries(builderProjects).forEach(([label, projects], position) => {
    options.push({
      id: sampleId(3, ++optionCount),
      version: 1,
      createdAt: stamp.now,
      updatedAt: stamp.now,
      updatedBy: stamp.by,
      listKey: 'builders',
      label,
      value: label.toLowerCase().replace(/\s+/g, '-'),
      position,
      status: 'active',
      aliases: [],
      meta: { projects },
    });
  });

  const optionId = (listKey: string, match: (o: ListOptionRecord) => boolean) =>
    options.find((o) => o.listKey === listKey && match(o))?.id;
  const areaOf = (area: string) =>
    options.find((o) => o.listKey === 'areas' && o.value === area.replace(/\s+/g, ''));

  const requirements: Requirement[] = rows.map((r) => {
    const area = areaOf(r.area);
    const created = `2026-12-${r.added.padStart(2, '0')}T05:30:00.000Z`;
    const by = `u-${r.by}`;
    const builderId = r.builder ? optionId('builders', (o) => o.label === r.builder) : undefined;
    const isBuilder = r.party === 'builder';
    const matchedBuilder = isBuilder ? optionId('builders', (o) => o.label === r.name) : undefined;
    const waiting = {
      new: 'team',
      called: 'team',
      siteVisit: 'customer',
      negotiation: 'md',
      closed: 'none',
    } as const;
    return {
      id: sampleId(5, r.n),
      version: 1,
      createdAt: created,
      updatedAt: created,
      updatedBy: `u-${r.addedBy ?? r.by}`,
      number: `YR-${String(r.n).padStart(4, '0')}`,
      createdBy: `u-${r.addedBy ?? r.by}`,
      party: r.party,
      name: r.name,
      locationText: area?.label ?? r.area,
      ...(area ? { locationId: area.id } : {}),
      ...(typeof r.data['gpsUrl'] === 'string' ? { gpsUrl: r.data['gpsUrl'] } : {}),
      ...(r.builder ? { builderText: r.builder, ...(builderId ? { builderId } : {}) } : {}),
      ...(matchedBuilder ? { builderId: matchedBuilder } : {}),
      contact:
        r.contact ??
        `98400${String(r.n * 7)
          .padStart(5, '0')
          .slice(-5)}`,
      ...(r.alt ? { altContact: r.alt } : {}),
      stage: r.stage,
      waitingOn: waiting[r.stage],
      handledBy: by,
      data: Object.fromEntries(Object.entries(r.data).filter(([k]) => k !== 'gpsUrl')),
      formVersion: 1,
    };
  });

  const note = (
    n: number,
    reqNo: number,
    callWith: Party,
    day: string,
    time: string,
    by: By,
    body: string,
  ): CallNote => ({
    id: sampleId(6, n),
    version: 1,
    createdAt: `2026-12-${day}T${time}:00.000Z`,
    updatedAt: `2026-12-${day}T${time}:00.000Z`,
    updatedBy: `u-${by}`,
    requirementId: sampleId(5, reqNo),
    callWith,
    body,
    notedAt: `2026-12-${day}T${time}:00.000Z`,
  });

  const callNotes: CallNote[] = [
    // Karthik Raman (1A)
    note(
      2,
      148,
      'builder',
      '20',
      '10:45',
      'priya',
      'Marudham has two 3 BHK flats left, 4th and 7th floor. Can show both on Sunday morning.',
    ),
    note(
      3,
      148,
      'buyer',
      '19',
      '06:00',
      'priya',
      'Prefers a higher floor. Bank loan approved, so he can book quickly.',
    ),
    note(4, 148, 'buyer', '18', '12:35', 'arun', 'First call. Moving from Tambaram, needs a school nearby.'),
    // Lakshmi Narayanan (1B)
    note(
      5,
      152,
      'seller',
      '20',
      '09:10',
      'arun',
      'Owner agreed to a site visit on Saturday. Keys are with the watchman.',
    ),
    note(
      6,
      152,
      'buyer',
      '19',
      '11:40',
      'arun',
      'Meena Sundaram may be interested. Sent her the photos on WhatsApp.',
    ),
    note(
      7,
      152,
      'seller',
      '17',
      '04:50',
      'arun',
      'First call. Selling because the family is moving to Bengaluru.',
    ),
    // Marudham Homes (1C)
    note(
      8,
      151,
      'builder',
      '20',
      '10:45',
      'priya',
      'Two 3 BHK flats left, 4th and 7th floor. Can hold the price until Friday.',
    ),
    note(
      9,
      151,
      'builder',
      '15',
      '06:30',
      'arun',
      'Open to a bulk booking discount for 5 or more flats in their next project.',
    ),
    note(10, 151, 'builder', '10', '10:00', 'priya', 'Sent the Lake View brochure. Handover is in February.'),
    // A few more
    note(11, 150, 'buyer', '13', '07:00', 'priya', 'Wants a ground floor flat for her parents.'),
    note(12, 149, 'seller', '12', '05:30', 'arun', 'Asking price is firm until the end of the month.'),
  ];

  return {
    users: sampleUsers,
    lists,
    listOptions: options,
    forms: buildFormRecords(() => sampleId(4, ++formCount), stamp),
    requirements,
    callNotes,
  };
}

// ---- sample properties (Phase 8) ----
// The twelve rows the matching tests use, and the rows demo mode shows. The Phase 9 indexer fills the real table.

const arun = { computerId: 'sample-arun', computerName: 'Arun K’s PC' };
const priyaPc = { computerId: 'sample-priya', computerName: 'Priya S’s PC' };
const sharedDrive = { computerId: 'sample-drive', computerName: 'Shared Drive' };

/**
 * `ready` is how many months from `now` the property can be moved into. 0 means it is ready now.
 * Dates move with the clock so the demo never shows a past date as "coming soon".
 */
export function buildSampleProperties(now: Date): StoredProperty[] {
  const ready = (months: number): string =>
    new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + months, 1)).toISOString().slice(0, 10);
  let n = 0;
  const row = (r: Omit<StoredProperty, 'id'>): StoredProperty => ({ id: sampleId(7, ++n), ...r });

  return [
    row({
      title: 'Marudham Homes, flat 7B',
      propertyType: 'apartment',
      locationText: 'Velachery, Chennai',
      priceMin: 105 * lakh,
      priceMax: 105 * lakh,
      sizeSqft: 1420,
      bedrooms: 3,
      facing: 'east',
      floor: 7,
      features: ['lift', 'covered car park'],
      readyFrom: ready(2),
      lat: 12.979,
      lng: 80.221,
      source: { fileType: 'XLSX', fileName: 'Available flats Dec.xlsx', locator: 'row 34', ...arun },
    }),
    row({
      title: 'Marudham Homes, flat 4A',
      propertyType: 'apartment',
      locationText: 'Velachery, Chennai',
      priceMin: 98 * lakh,
      priceMax: 98 * lakh,
      sizeSqft: 1380,
      bedrooms: 3,
      facing: 'north',
      floor: 4,
      features: ['lift', 'covered car park'],
      readyFrom: ready(2),
      lat: 12.979,
      lng: 80.221,
      source: { fileType: 'XLSX', fileName: 'Available flats Dec.xlsx', locator: 'row 31', ...arun },
    }),
    row({
      title: 'Thaennilam Builders, flat 5C',
      propertyType: 'apartment',
      locationText: 'Pallikaranai, Chennai',
      priceMin: 108 * lakh,
      priceMax: 108 * lakh,
      sizeSqft: 1350,
      bedrooms: 3,
      facing: 'east',
      floor: 5,
      features: ['lift', 'covered car park'],
      readyFrom: ready(6),
      lat: 12.935,
      lng: 80.214,
      source: { fileType: 'PDF', fileName: 'Thaennilam brochure.pdf', locator: 'page 6', ...sharedDrive },
    }),
    row({
      title: 'Sunrise Residency, flat 2C',
      propertyType: 'apartment',
      locationText: 'Velachery, Chennai',
      priceMin: 114 * lakh,
      priceMax: 114 * lakh,
      sizeSqft: 1300,
      bedrooms: 3,
      facing: 'west',
      floor: 2,
      features: ['lift'],
      readyFrom: ready(8),
      lat: 12.983,
      lng: 80.219,
      source: { fileType: 'XLSX', fileName: 'Available flats Dec.xlsx', locator: 'row 12', ...arun },
    }),
    row({
      title: 'Lakeview Towers, flat 9A',
      propertyType: 'apartment',
      locationText: 'Adyar, Chennai',
      priceMin: 135 * lakh,
      priceMax: 135 * lakh,
      sizeSqft: 1050,
      bedrooms: 2,
      facing: 'east',
      floor: 9,
      features: ['lift', 'gym', 'swimming pool', 'car park'],
      readyFrom: ready(1),
      lat: 13.0067,
      lng: 80.257,
      source: { fileType: 'XLSX', fileName: 'Resale list.xlsx', locator: 'row 8', ...priyaPc },
    }),
    row({
      title: 'Greenfield Gardens, villa 12',
      propertyType: 'villa',
      locationText: 'Injambakkam, Chennai',
      priceMin: 320 * lakh,
      priceMax: 320 * lakh,
      sizeSqft: 2600,
      bedrooms: 4,
      facing: 'east',
      features: ['car park', 'gated community', 'security'],
      readyFrom: ready(0),
      lat: 12.92,
      lng: 80.251,
      source: { fileType: 'XLSX', fileName: 'Villas.xlsx', locator: 'row 5', ...arun },
    }),
    row({
      title: 'Casa Verde, villa 3',
      propertyType: 'villa',
      locationText: 'Thoraipakkam, Chennai',
      priceMin: 210 * lakh,
      priceMax: 210 * lakh,
      sizeSqft: 2100,
      bedrooms: 3,
      facing: 'north',
      features: ['covered car park', 'security', 'power backup'],
      readyFrom: ready(3),
      lat: 12.933,
      lng: 80.23,
      source: { fileType: 'PDF', fileName: 'Casa Verde brochure.pdf', locator: 'page 2', ...sharedDrive },
    }),
    row({
      title: 'Plot 18, Sholinganallur',
      propertyType: 'land',
      locationText: 'Sholinganallur, Chennai',
      priceMin: 165 * lakh,
      priceMax: 165 * lakh,
      sizeSqft: 7200,
      grounds: 3,
      facing: 'east',
      readyFrom: ready(0),
      source: { fileType: 'XLSX', fileName: 'Land list.xlsx', locator: 'row 22', ...arun },
    }),
    row({
      title: 'Plot 7, Sholinganallur',
      propertyType: 'land',
      locationText: 'Sholinganallur, Chennai',
      priceMin: 110 * lakh,
      priceMax: 110 * lakh,
      sizeSqft: 4800,
      grounds: 2,
      facing: 'north',
      readyFrom: ready(0),
      source: { fileType: 'XLSX', fileName: 'Land list.xlsx', locator: 'row 9', ...arun },
    }),
    row({
      title: 'Plot 31, Medavakkam',
      propertyType: 'land',
      locationText: 'Medavakkam, Chennai',
      priceMin: 190 * lakh,
      priceMax: 190 * lakh,
      sizeSqft: 9600,
      grounds: 4,
      facing: 'west',
      readyFrom: ready(0),
      source: { fileType: 'XLSX', fileName: 'Land list.xlsx', locator: 'row 31', ...arun },
    }),
    row({
      title: 'Elite Heights, flat 3D',
      propertyType: 'apartment',
      locationText: 'Tambaram, Chennai',
      priceMin: 68 * lakh,
      priceMax: 68 * lakh,
      sizeSqft: 980,
      bedrooms: 2,
      facing: 'south',
      floor: 3,
      features: ['lift', 'car park'],
      readyFrom: ready(4),
      lat: 12.9249,
      lng: 80.1,
      source: { fileType: 'XLSX', fileName: 'Resale list.xlsx', locator: 'row 15', ...priyaPc },
    }),
    row({
      title: 'Orchid Residency, flat 6B',
      propertyType: 'apartment',
      locationText: 'Medavakkam, Chennai',
      priceMin: 88 * lakh,
      priceMax: 88 * lakh,
      sizeSqft: 1020,
      bedrooms: 2,
      facing: 'east',
      floor: 6,
      features: ['lift', 'covered car park', 'power backup'],
      readyFrom: ready(1),
      source: { fileType: 'PDF', fileName: 'Orchid brochure.pdf', locator: 'page 3', ...sharedDrive },
    }),
  ];
}
