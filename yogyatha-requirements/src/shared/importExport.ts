import { normaliseText } from './matching';
import { parsePrice, type PriceValue } from './price';
import { mobileError, normaliseMobile } from './validation';
import { priceKeyByParty } from './summary';
import type { Party } from './types';

// Import from Excel (docs/01 section 5.9). The columns an import can fill. The person maps their own column names to
// these in the import dialog, and the app suggests a match from the header text.

export const importTargetKeys = [
  'party',
  'name',
  'contact',
  'altContact',
  'locationText',
  'stage',
  'handledBy',
  'propertyType',
  'size',
  'price',
  'details',
] as const;
export type ImportTargetKey = (typeof importTargetKeys)[number];

export interface ImportTarget {
  key: ImportTargetKey;
  required: boolean;
  /** Header texts that are suggested for this column, compared without case, spaces and punctuation. */
  aliases: readonly string[];
}

export const importTargets: readonly ImportTarget[] = [
  {
    key: 'party',
    required: true,
    aliases: ['party', 'type', 'category', 'buyerseller', 'thisisfor', 'customertype'],
  },
  {
    key: 'name',
    required: true,
    aliases: ['name', 'customername', 'clientname', 'fullname', 'builder', 'builder name'],
  },
  {
    key: 'contact',
    required: true,
    aliases: ['contact', 'mobile', 'mobilenumber', 'phone', 'phonenumber', 'contactnumber', 'cell'],
  },
  {
    key: 'altContact',
    required: false,
    aliases: [
      'alternatecontact',
      'altcontact',
      'alternatemobile',
      'altmobile',
      'secondnumber',
      'phone2',
      'mobile2',
    ],
  },
  {
    key: 'locationText',
    required: true,
    aliases: ['location', 'area', 'place', 'locality', 'preferredlocation'],
  },
  { key: 'stage', required: false, aliases: ['stage', 'status'] },
  {
    key: 'handledBy',
    required: false,
    aliases: ['handledby', 'assignedto', 'owner', 'staff', 'salesperson'],
  },
  { key: 'propertyType', required: false, aliases: ['propertytype', 'property', 'typeofproperty'] },
  { key: 'size', required: false, aliases: ['size', 'bhk', 'configuration'] },
  { key: 'price', required: false, aliases: ['price', 'budget', 'askingprice', 'pricerange', 'amount'] },
  {
    key: 'details',
    required: false,
    aliases: ['details', 'notes', 'remarks', 'requirement', 'description', 'comments'],
  },
].map((t) => ({ ...t, aliases: t.aliases.map(normaliseText) })) as readonly ImportTarget[];

/** For each import column, the number of the sheet column chosen for it, or -1 for "not in my file". */
export type ImportMapping = Record<ImportTargetKey, number>;

/** Matches header texts to import columns by name. A sheet column is used for one import column only. */
export function suggestMapping(headers: readonly string[]): ImportMapping {
  const mapping = Object.fromEntries(importTargetKeys.map((k) => [k, -1])) as ImportMapping;
  const used = new Set<number>();
  const normal = headers.map(normaliseText);
  for (const target of importTargets) {
    const at = normal.findIndex((h, i) => !used.has(i) && h !== '' && target.aliases.includes(h));
    if (at >= 0) {
      mapping[target.key] = at;
      used.add(at);
    }
  }
  return mapping;
}

/** The import columns that are required and have no sheet column chosen. */
export function missingRequired(mapping: ImportMapping): ImportTargetKey[] {
  return importTargets.filter((t) => t.required && mapping[t.key] < 0).map((t) => t.key);
}

export interface ImportOption {
  value: string;
  label: string;
}
export interface ImportContext {
  stages: readonly ImportOption[];
  propertyTypes: readonly ImportOption[];
  sizes: readonly ImportOption[];
  users: readonly ImportOption[];
  /** Used when the Handled by column is empty. */
  me: string;
}

export interface ImportedValues {
  party: Party;
  name: string;
  locationText: string;
  contact: string;
  altContact?: string;
  stage: string;
  handledBy: string;
  data: Record<string, unknown>;
}

export type RowResult = { ok: true; values: ImportedValues } | { ok: false; reason: string };

const parties: Record<string, Party> = {
  buyer: 'buyer',
  buyers: 'buyer',
  seller: 'seller',
  sellers: 'seller',
  builder: 'builder',
  builders: 'builder',
};

function pick(options: readonly ImportOption[], text: string): string | undefined {
  const t = normaliseText(text);
  return options.find((o) => normaliseText(o.label) === t || normaliseText(o.value) === t)?.value;
}

/**
 * Checks one sheet row and turns it into record values, or says why the row cannot be imported.
 * `cells` holds the text of each import column. Empty optional columns are left out.
 */
export function convertRow(cells: Partial<Record<ImportTargetKey, string>>, ctx: ImportContext): RowResult {
  const get = (k: ImportTargetKey) => (cells[k] ?? '').trim();

  const partyText = get('party');
  const party = parties[normaliseText(partyText)];
  if (!partyText) return { ok: false, reason: 'Party is empty. Use Buyer, Seller or Builder.' };
  if (!party) return { ok: false, reason: `Party “${partyText}” is not Buyer, Seller or Builder.` };

  const name = get('name');
  if (!name) return { ok: false, reason: 'Name is empty.' };

  const locationText = get('locationText');
  if (!locationText) return { ok: false, reason: 'Location is empty.' };

  const contactText = get('contact');
  if (!contactText) return { ok: false, reason: 'Mobile number is empty.' };
  const contactProblem = mobileError(contactText);
  if (contactProblem) return { ok: false, reason: `Mobile number “${contactText}”: ${contactProblem}` };

  const altText = get('altContact');
  const altProblem = altText ? mobileError(altText) : null;
  if (altProblem) return { ok: false, reason: `Alternate mobile “${altText}”: ${altProblem}` };

  const data: Record<string, unknown> = {};
  if (get('propertyType')) {
    const found = pick(ctx.propertyTypes, get('propertyType'));
    if (found === undefined)
      return { ok: false, reason: `Property type “${get('propertyType')}” is not in the list.` };
    data['propertyType'] = found;
  }
  if (get('size')) {
    const found = pick(ctx.sizes, get('size'));
    if (found === undefined) return { ok: false, reason: `Size “${get('size')}” is not in the list.` };
    data['size'] = found;
  }

  let stage = 'new';
  if (get('stage')) {
    const found = pick(ctx.stages, get('stage'));
    if (found === undefined) return { ok: false, reason: `Stage “${get('stage')}” is not in the list.` };
    stage = found;
  }

  let handledBy = ctx.me;
  if (get('handledBy')) {
    const found = pick(ctx.users, get('handledBy'));
    if (found === undefined) return { ok: false, reason: `Handled by “${get('handledBy')}” is not a user.` };
    handledBy = found;
  }

  if (get('price')) {
    const price: PriceValue | null | undefined = parsePrice(get('price'));
    if (!price)
      return { ok: false, reason: `Price “${get('price')}” is not an amount like 95 lakh or 1.1 crore.` };
    data[priceKeyByParty[party]] = price;
  }
  if (get('details')) data['details'] = get('details');

  return {
    ok: true,
    values: {
      party,
      name,
      locationText,
      contact: normaliseMobile(contactText),
      ...(altText ? { altContact: normaliseMobile(altText) } : {}),
      stage,
      handledBy,
      data,
    },
  };
}
