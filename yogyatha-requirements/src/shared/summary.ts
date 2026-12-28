import { formatPrice, isPriceValue } from './price';
import type { Requirement } from './types';

/** Where each party keeps its price in `data`. */
export const priceKeyByParty = { buyer: 'budget', seller: 'askingPrice', builder: 'priceRange' } as const;

/** Looks up the label of a saved option, for example propertyTypes + apartment gives "Apartment". */
export type LabelOf = (listKey: string, value: string) => string;

/** "3 BHK apartment" or "Villa": the size and type of the property, without the price. Empty when neither is set. */
export function propertyKind(r: Requirement, labelOf: LabelOf): string {
  const text = (key: string) => (typeof r.data[key] === 'string' ? (r.data[key] as string) : '');
  const size = text('size') ? labelOf('sizes', text('size')) : '';
  const type = text('propertyType') ? labelOf('propertyTypes', text('propertyType')) : '';
  return size ? `${size} ${type.toLowerCase()}`.trim() : type;
}

/**
 * The one-line text in the Requirement column: "3 BHK apartment, ₹95 lakh to ₹1.1 crore".
 * It is built from the record each time, so it always matches the form. Falls back to the Details text.
 */
export function requirementSummary(r: Requirement, labelOf: LabelOf): string {
  const text = (key: string) => (typeof r.data[key] === 'string' ? (r.data[key] as string) : '');
  const kind = propertyKind(r, labelOf);

  const price = r.data[priceKeyByParty[r.party]];
  const money = isPriceValue(price) ? formatPrice(price) : '';
  const priced = money && r.party === 'seller' ? `asking ${money}` : money;

  const parts = [kind, priced].filter(Boolean);
  if (parts.length > 0) return parts.join(', ');
  return text('details');
}
