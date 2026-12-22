/** Price ranges are stored as rupees (docs/03). People type "95L", "1.1cr" or "95 lakh to 1.1 crore". */

export interface PriceValue {
  min: number;
  max: number;
}

const lakh = 100_000;
const crore = 10_000_000;

export const priceHelp = 'Enter an amount like 95 lakh, 1.1 crore or 95L to 1.1cr.';

type Unit = 'lakh' | 'crore' | 'thousand' | 'none';

function unitOf(text: string): Unit {
  const t = text.toLowerCase();
  if (/^(cr|crore|crores)$/.test(t)) return 'crore';
  if (/^(l|lac|lacs|lakh|lakhs)$/.test(t)) return 'lakh';
  if (/^(k|thousand)$/.test(t)) return 'thousand';
  return 'none';
}

const factor: Record<Unit, number> = { lakh, crore, thousand: 1000, none: 1 };

/**
 * Reads one or two amounts. "95L to 1.1cr", "95-110 lakh" (the unit at the end applies to both) and "₹2.4 crore" all work.
 * A bare number is taken as rupees only when it is at least 1,000.
 * Returns null when the text cannot be read, and undefined for empty text.
 */
export function parsePrice(input: string): PriceValue | null | undefined {
  const text = input
    .toLowerCase()
    .replace(/^[a-z.\s]+(?=[\d₹])/, '') // a leading word such as "asking" or "rs."
    .replace(/[₹,]/g, '')
    .trim();
  if (!text) return undefined;

  const parts = text.split(/\s*(?:\bto\b|-|–|—)\s*/).filter(Boolean);
  if (parts.length === 0 || parts.length > 2) return null;

  const read = (p: string) => {
    const m = /^(\d+(?:\.\d+)?)\s*([a-z]*)$/.exec(p.trim());
    if (!m) return null;
    return { n: Number(m[1]), unit: unitOf(m[2] ?? ''), raw: m[2] ?? '' };
  };
  const first = read(parts[0] as string);
  const second = parts[1] ? read(parts[1]) : first;
  if (!first || !second) return null;
  if ((first.raw && first.unit === 'none') || (second.raw && second.unit === 'none')) return null;

  // "95-110 lakh": the first amount has no unit, so it takes the unit of the second.
  const firstUnit =
    first.unit === 'none' && second.unit !== 'none' && parts.length === 2 ? second.unit : first.unit;
  const toRupees = (n: number, u: Unit) => Math.round(n * factor[u]);
  const min = toRupees(first.n, firstUnit);
  const max = toRupees(second.n, second.unit);
  if (firstUnit === 'none' && min < 1000) return null;
  if (second.unit === 'none' && max < 1000) return null;
  if (min > max) return { min: max, max: min };
  return { min, max };
}

function amount(rupees: number): string {
  const trim = (n: number) => String(Number(n.toFixed(2)));
  if (rupees >= crore) return `₹${trim(rupees / crore)} crore`;
  if (rupees >= lakh) return `₹${trim(rupees / lakh)} lakh`;
  return `₹${rupees.toLocaleString('en-IN')}`;
}

/** "₹95 lakh to ₹1.1 crore", or "₹2.4 crore" when both ends are equal. */
export function formatPrice(value: PriceValue): string {
  return value.min === value.max ? amount(value.min) : `${amount(value.min)} to ${amount(value.max)}`;
}

export function isPriceValue(v: unknown): v is PriceValue {
  return (
    typeof v === 'object' &&
    v !== null &&
    typeof (v as PriceValue).min === 'number' &&
    typeof (v as PriceValue).max === 'number'
  );
}
