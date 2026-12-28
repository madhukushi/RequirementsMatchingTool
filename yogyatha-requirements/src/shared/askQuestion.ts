import { normaliseText } from './matching';
import type { StoredProperty } from './properties';
import { featuresIn, hasFeature, type Facing, type PropertyRow } from './properties';
import type { Party } from './types';

/**
 * Reads a question by fixed words, not by AI, so the rows in an answer are predictable and can be tested. The AI only
 * writes the sentence above the table.
 */

export interface Range {
  min?: number;
  max?: number;
  /** "above 2 grounds" leaves out exactly 2. "at least 2" does not. */
  strict: boolean;
}

export interface AskQuery {
  intent: 'find' | 'notCalled' | 'draftReply';
  days?: number;
  party?: Party;
  propertyType?: string;
  bedrooms?: number;
  grounds?: Range;
  price?: Range;
  /** Areas the question names, as normalised text. */
  areas: string[];
  ready: boolean;
  facing?: Facing;
  features: string[];
  /** True when the question says something about a property. */
  hasFilters: boolean;
}

const lakh = 100_000;
const more = 'above|over|more than|greater than|at least|minimum|min';
const less = 'below|under|less than|up to|upto|within|at most|maximum|max';

function rangeOf(word: string | undefined, n: number): Range {
  const w = word?.toLowerCase();
  if (!w) return { min: n, max: n, strict: false };
  if (new RegExp(`^(?:${more})$`).test(w)) {
    return { min: n, strict: !/^(?:at least|min)/.test(w) };
  }
  return { max: n, strict: /^(?:below|under|less)/.test(w) };
}

const groundsPattern = new RegExp(`(?:\\b(${more}|${less})\\s+)?(\\d+(?:\\.\\d+)?)\\s*grounds?\\b`, 'i');
const pricePattern = new RegExp(
  `\\b(${more}|${less})\\s+(?:rs\\.?\\s*|₹\\s*)?(\\d+(?:\\.\\d+)?)\\s*(lakhs?|lacs?|l|crores?|cr)\\b`,
  'i',
);

const typeWords: readonly (readonly [string, RegExp])[] = [
  ['villa', /\bvillas?\b/i],
  ['land', /\b(?:lands?|plots?|sites?(?!\s*visit))\b/i],
  ['house', /\b(?:independent\s+)?houses?\b/i],
  ['apartment', /\b(?:apartments?|flats?)\b/i],
];

export function readQuestion(question: string, areaNames: readonly string[]): AskQuery {
  const q = question.trim();
  const flat = normaliseText(q);

  // "Injambakkam" must not also find a shorter name inside it, so longer names are taken first.
  const areas: string[] = [];
  let left = flat;
  for (const name of [...new Set(areaNames.map(normaliseText))].sort((a, b) => b.length - a.length)) {
    if (name.length < 4 || !left.includes(name)) continue;
    areas.push(name);
    left = left.replace(name, ' ');
  }

  const bhk = /(\d+)\s*(?:bhk|bed(?:room)?s?)\b/i.exec(q);
  const grounds = groundsPattern.exec(q);
  const price = pricePattern.exec(q);
  const facing = /\b(east|west|north|south)(?:\s*-?\s*facing)\b/i.exec(q);
  const propertyType = typeWords.find(([, re]) => re.test(q))?.[0];
  const features = featuresIn(q);
  const ready = /\bready\b|\bimmediate(?:ly)?\b/i.test(q);
  const party: Party | undefined = /\bbuilders?\b/i.test(q)
    ? 'builder'
    : /\b(?:sellers?|owners?)\b/i.test(q)
      ? 'seller'
      : /\b(?:buyers?|customers?)\b/i.test(q)
        ? 'buyer'
        : undefined;

  const notCalled = /\b(?:not|never|no one|nobody|n[o’']t|haven[’']?t|hasn[’']?t)\b.*\bcall/i.test(q);
  const draft =
    /\b(?:draft|write|compose)\b/i.test(q) && /\b(?:reply|message|sms|whatsapp|email|letter)\b/i.test(q);
  const priced = price
    ? Math.round(Number(price[2]) * (/^c/i.test(price[3] ?? '') ? 100 : 1) * lakh)
    : undefined;

  return {
    intent: draft ? 'draftReply' : notCalled ? 'notCalled' : 'find',
    ...(notCalled ? { days: /\bmonth\b/i.test(q) ? 30 : /\btoday\b/i.test(q) ? 1 : 7 } : {}),
    ...(party ? { party } : {}),
    ...(propertyType ? { propertyType } : {}),
    ...(bhk ? { bedrooms: Number(bhk[1]) } : {}),
    ...(grounds ? { grounds: rangeOf(grounds[1], Number(grounds[2])) } : {}),
    ...(priced !== undefined ? { price: rangeOf(price?.[1], priced) } : {}),
    areas,
    ready,
    ...(facing ? { facing: facing[1]?.toLowerCase() as Facing } : {}),
    features,
    hasFilters: !!(
      propertyType ||
      bhk ||
      grounds ||
      price ||
      areas.length ||
      ready ||
      facing ||
      features.length
    ),
  };
}

const fits = (low: number | undefined, high: number | undefined, r: Range): boolean => {
  if (low === undefined || high === undefined) return false; // the file does not say, so it is not claimed to fit
  if (r.min !== undefined && (r.strict ? high <= r.min : high < r.min)) return false;
  if (r.max !== undefined && (r.strict ? low >= r.max : low > r.max)) return false;
  return true;
};

/** Does a property fit everything the question asks for? "Ready" is shown as a column, because many files leave it out. */
export function fitsQuestion(p: PropertyRow | StoredProperty, q: AskQuery): boolean {
  if (q.propertyType && p.propertyType !== q.propertyType) return false;
  if (q.bedrooms !== undefined && p.bedrooms !== q.bedrooms) return false;
  if (q.grounds && !fits(p.grounds, p.grounds, q.grounds)) return false;
  if (q.price && !fits(p.priceMin, p.priceMax, q.price)) return false;
  if (q.areas.length > 0) {
    const where = normaliseText(`${p.locationText} ${p.title}`);
    if (!q.areas.some((a) => where.includes(a))) return false;
  }
  if (q.facing && p.facing !== q.facing) return false;
  return q.features.every((f) => hasFeature(p.features ?? [], f));
}

const unitWord = '(lakhs?|lacs?|crores?|cr|grounds?|sq\\.?\\s*ft|bhk|%)';
const numberPattern = new RegExp(`(\\d[\\d,]*(?:\\.\\d+)?)\\s*${unitWord}?`, 'gi');
const unitKey = (u: string | undefined): string => {
  const w = (u ?? '').toLowerCase().replace(/[\s.]/g, '');
  if (/^l/.test(w)) return 'lakh';
  if (/^cr/.test(w)) return 'crore';
  if (/^ground/.test(w)) return 'ground';
  return w;
};

function numbersIn(text: string): { n: number; unit: string }[] {
  return [...text.matchAll(numberPattern)].map((m) => ({
    n: Number((m[1] ?? '').replace(/,/g, '')),
    unit: unitKey(m[2]),
  }));
}

/**
 * The numbers in an AI sentence that are not in what it was given (docs/05 principle 4: never invent prices or areas).
 * Small whole numbers with no unit are let through, because the AI may count rows ("we have 3 plots").
 */
export function unsupportedNumbers(answer: string, evidence: string): string[] {
  const known = numbersIn(evidence);
  const exact = new Set(known.map((k) => `${k.n}${k.unit}`));
  const plain = new Set(known.map((k) => k.n));
  return numbersIn(answer.replace(/\[?\bS\d+\b\]?/g, ' '))
    .filter(({ n, unit }) => {
      if (unit) return !exact.has(`${n}${unit}`);
      return !(Number.isInteger(n) && n < 20) && !plain.has(n);
    })
    .map(({ n, unit }) => `${n}${unit ? ` ${unit}` : ''}`);
}
