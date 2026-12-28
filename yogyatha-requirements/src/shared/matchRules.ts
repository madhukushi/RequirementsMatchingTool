import { distanceKm, type Coordinates } from './gps';
import { formatPrice, isPriceValue, type PriceValue } from './price';
import { featuresIn, hasFeature, type Facing, type PropertyRow } from './properties';

/**
 * The matching rules (docs/05 section 5). They are plain functions with no database, so every yes and no is
 * predictable and can be tested. Reading the Details text is by fixed words, not by AI (docs/05 section 5 step 1).
 */

export type NeedKey = 'size' | 'budget' | 'area' | 'mustHave' | 'prefers' | 'moveIn';
/** `near` is a small miss that still deserves a look (one size off, up to 5% over budget). `unknown` is not listed in the file. */
export type NeedStatus = 'met' | 'near' | 'missed' | 'unknown';

export interface NeedResult {
  key: NeedKey;
  status: NeedStatus;
  /** What was found in the property, for example "Within budget" or "North facing, 4th floor". */
  text: string;
}

export interface SizeNeed {
  kind: 'bhk' | 'ground';
  n: number;
  /** "4 grounds or more". */
  atLeast: boolean;
}

export interface Needs {
  propertyType?: string;
  size?: SizeNeed;
  budget?: PriceValue;
  area?: { key: string; label: string; coords?: Coordinates; radiusKm: number; radiusStated: boolean };
  mustHave: string[];
  prefers: string[];
  /** `by` is the last day the property may become ready (YYYY-MM-DD). `label` is what the customer said, such as "Before April". */
  moveIn?: { by: string; label: string };
}

/** How far a price may go over the top of the budget and still be a near match (docs/05 section 5). */
export const nearBudgetShare = 0.05;
/** Used when the Details text gives no distance (docs/05 section 5). */
export const defaultRadiusKm = 3;
/** "Higher floor" means this floor or above. */
export const higherFloorFrom = 5;
/** Most matches kept for one requirement. */
export const matchLimit = 30;

const monthNames = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

const day = 86_400_000;
const isoDay = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

const capital = (text: string): string => (text ? text.charAt(0).toUpperCase() + text.slice(1) : text);

function ordinal(n: number): string {
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
  return `${n}${{ 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] ?? 'th'}`;
}

/** "Lift and covered car park": the items joined for a sentence, first letter in capitals. */
export const listText = (items: readonly string[]): string => capital(joinList(items));

const joinList = (items: readonly string[]): string =>
  items.length <= 2 ? items.join(' and ') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;

/** "3bhk" is 3 BHK, "3grounds" is 3 grounds, and "4grounds" (the last size) means four or more. */
export function parseSize(value: string | undefined): SizeNeed | undefined {
  if (!value) return undefined;
  const bhk = /^(\d+)bhk$/i.exec(value);
  if (bhk) return { kind: 'bhk', n: Number(bhk[1]), atLeast: false };
  const ground = /^(\d+)grounds?$/i.exec(value);
  if (ground) return { kind: 'ground', n: Number(ground[1]), atLeast: Number(ground[1]) >= 4 };
  return undefined;
}

const sizeText = (kind: SizeNeed['kind'], n: number): string =>
  kind === 'bhk' ? `${n} BHK` : `${n} ground${n === 1 ? '' : 's'}`;

// ---- reading the Details text ----

const preferCue =
  /\b(?:prefer(?:s|red)?|preferably|ideally|if possible|nice to have|good to have|would like|bonus)\b/i;
const mustCue = /\b(?:must|needs?|should have|only|compulsory|essential|required)\b/i;

const preferenceWords: readonly (readonly [string, RegExp])[] = [
  ['east facing', /\beast[\s-]*facing\b/i],
  ['west facing', /\bwest[\s-]*facing\b/i],
  ['north facing', /\bnorth[\s-]*facing\b/i],
  ['south facing', /\bsouth[\s-]*facing\b/i],
  ['higher floor', /\b(?:higher|upper|top)\s+floors?\b/i],
  ['ground floor', /\bground\s+floor\b/i],
];

const monthPattern =
  'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?';
const monthCue = new RegExp(`\\b(before|by|till|until|in|within)\\s+(${monthPattern})\\b`, 'i');

function monthIndexOf(word: string): number {
  const start = word.slice(0, 3).toLowerCase();
  return monthNames.findIndex((m) => m.toLowerCase().startsWith(start));
}

function readMoveIn(text: string, now: Date): Needs['moveIn'] {
  const months = /\bwithin\s+(\d{1,2})\s+months?\b/i.exec(text);
  if (months) {
    const n = Number(months[1]);
    const by = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + n, now.getUTCDate());
    return { by: isoDay(by), label: `Within ${n} month${n === 1 ? '' : 's'}` };
  }
  const cue = monthCue.exec(text);
  if (cue) {
    const word = (cue[1] as string).toLowerCase();
    const month = monthIndexOf(cue[2] as string);
    // A month that has already passed this year means next year.
    const year = now.getUTCFullYear() + (month < now.getUTCMonth() ? 1 : 0);
    // "Before April" ends on 31 March. "By April" and "in April" end on 30 April.
    const by = word === 'before' ? Date.UTC(year, month, 1) - day : Date.UTC(year, month + 1, 1) - day;
    return { by: isoDay(by), label: `${capital(word)} ${monthNames[month]}` };
  }
  if (/\b(?:immediate(?:ly)?|ready[\s-]to[\s-]move|move[\s-]in\s+(?:now|asap))\b/i.test(text)) {
    return { by: isoDay(now.getTime()), label: 'Immediately' };
  }
  return undefined;
}

export interface DetailsNeeds {
  mustHave: string[];
  prefers: string[];
  radiusKm: number;
  /** True when the text gave a distance, such as "within 2 km". */
  radiusStated: boolean;
  moveIn?: Needs['moveIn'];
}

/**
 * Reads the Details text. Amenities such as a lift or a car park are must-haves. Facing and floor words are
 * preferences. "Prefers", "ideally" and similar words turn what follows in the sentence into preferences, and
 * "must" and "needs" turn it into must-haves.
 */
export function readDetails(text: string, now: Date): DetailsNeeds {
  const mustHave: string[] = [];
  const prefers: string[] = [];
  const add = (list: string[], item: string) => {
    if (!list.includes(item) && !mustHave.includes(item) && !prefers.includes(item)) list.push(item);
  };

  for (const sentence of text.split(/[.;!\n]+/)) {
    let mode: 'default' | 'prefer' | 'must' = 'default';
    for (const part of sentence.split(/,|\band\b/i)) {
      if (preferCue.test(part)) mode = 'prefer';
      else if (mustCue.test(part)) mode = 'must';
      for (const feature of featuresIn(part)) add(mode === 'prefer' ? prefers : mustHave, feature);
      for (const [word, pattern] of preferenceWords) {
        if (pattern.test(part)) add(mode === 'must' ? mustHave : prefers, word);
      }
    }
  }

  const radius = /\bwithin\s+(\d+(?:\.\d+)?)\s*km\b/i.exec(text);
  return {
    mustHave,
    prefers,
    radiusKm: radius ? Number(radius[1]) : defaultRadiusKm,
    radiusStated: radius !== null,
    moveIn: readMoveIn(text, now),
  };
}

export interface NeedsInput {
  /** List value, for example `apartment`. */
  propertyType?: string;
  /** List value, for example `3bhk`. */
  size?: string;
  budget?: unknown;
  details?: string;
  /** The area the requirement is in, matched to the Areas list. */
  area?: { key: string; label: string };
  gps?: Coordinates | null;
}

/** Turns a requirement into the list of needs to check. A need that the requirement does not state is not checked. */
export function buildNeeds(input: NeedsInput, now: Date): Needs {
  const details = readDetails(input.details ?? '', now);
  const size = parseSize(input.size);
  return {
    ...(input.propertyType ? { propertyType: input.propertyType } : {}),
    ...(size ? { size } : {}),
    ...(isPriceValue(input.budget) ? { budget: input.budget } : {}),
    ...(input.area
      ? {
          area: {
            ...input.area,
            ...(input.gps ? { coords: input.gps } : {}),
            radiusKm: details.radiusKm,
            radiusStated: details.radiusStated,
          },
        }
      : {}),
    mustHave: details.mustHave,
    prefers: details.prefers,
    ...(details.moveIn ? { moveIn: details.moveIn } : {}),
  };
}

// ---- checking one property ----

export interface Evaluation {
  needs: NeedResult[];
  met: number;
  near: number;
  /** Needs the file does not say anything about. They are not held against the property. */
  unknown: number;
  total: number;
  /** How far the price is from the middle of the budget. Smaller is closer. */
  priceGap: number;
}

const placeName = (text: string): string => text.split(',')[0]?.trim() ?? text;

function checkSize(need: SizeNeed, p: PropertyRow): NeedResult {
  const have = need.kind === 'bhk' ? p.bedrooms : p.grounds;
  if (have === undefined) return { key: 'size', status: 'unknown', text: 'Size not listed' };
  const text = sizeText(need.kind, have);
  if (have === need.n || (need.atLeast && have >= need.n)) return { key: 'size', status: 'met', text };
  if (Math.abs(have - need.n) === 1) {
    return {
      key: 'size',
      status: 'near',
      text: `${text}, one ${have < need.n ? 'less' : 'more'} than needed`,
    };
  }
  return { key: 'size', status: 'missed', text };
}

function checkBudget(budget: PriceValue, p: PropertyRow): NeedResult {
  if (p.priceMin === undefined || p.priceMax === undefined) {
    return { key: 'budget', status: 'unknown', text: 'Price not listed' };
  }
  if (p.priceMin <= budget.max && p.priceMax >= budget.min) {
    return { key: 'budget', status: 'met', text: 'Within budget' };
  }
  if (p.priceMax < budget.min) {
    return {
      key: 'budget',
      status: 'missed',
      text: `${formatPrice({ min: p.priceMax, max: p.priceMax })}, below the budget`,
    };
  }
  const over = (p.priceMin - budget.max) / budget.max;
  const price = formatPrice({ min: p.priceMin, max: p.priceMin });
  if (over <= nearBudgetShare) {
    return {
      key: 'budget',
      status: 'near',
      text: `${price}, ${Math.max(1, Math.round(over * 100))}% over budget`,
    };
  }
  return { key: 'budget', status: 'missed', text: `${price}, over budget` };
}

function checkArea(
  area: NonNullable<Needs['area']>,
  p: PropertyRow,
  areaKey: string | undefined,
): NeedResult {
  const here = placeName(p.locationText);
  if (areaKey !== undefined && areaKey === area.key) return { key: 'area', status: 'met', text: here };
  if (area.coords && p.lat !== undefined && p.lng !== undefined) {
    const km = distanceKm(area.coords, { lat: p.lat, lng: p.lng }).toFixed(1);
    return Number(km) <= area.radiusKm
      ? { key: 'area', status: 'met', text: `${here}, ${km} km away` }
      : { key: 'area', status: 'missed', text: `${here}, ${km} km away (limit ${area.radiusKm} km)` };
  }
  if (!p.locationText) return { key: 'area', status: 'unknown', text: 'Area not listed' };
  // No straight-line distance without coordinates on both sides (docs/07 section C).
  return {
    key: 'area',
    status: 'missed',
    text: `${here}, not ${area.label}. Distance not checked`,
  };
}

function checkMustHave(wanted: readonly string[], p: PropertyRow): NeedResult {
  if (!p.features) return { key: 'mustHave', status: 'unknown', text: 'Features not listed' };
  const features = p.features;
  const missing = wanted.filter((f) => !hasFeature(features, f));
  if (missing.length === 0) {
    return { key: 'mustHave', status: 'met', text: capital(joinList(wanted)) };
  }
  return { key: 'mustHave', status: 'missed', text: `${capital(joinList(missing))} not listed` };
}

function checkPrefers(wanted: readonly string[], p: PropertyRow): NeedResult {
  let missed = false;
  let unknown = false;
  const facts: string[] = [];
  const note = (fact: string | undefined, ok: boolean | undefined, whenUnknown: string) => {
    if (ok === undefined) {
      unknown = true;
      facts.push(whenUnknown);
      return;
    }
    if (!ok) missed = true;
    if (fact && !facts.includes(fact)) facts.push(fact);
  };
  for (const word of wanted) {
    const facing = /^(east|west|north|south) facing$/.exec(word)?.[1] as Facing | undefined;
    if (facing) {
      note(
        p.facing ? `${capital(p.facing)} facing` : undefined,
        p.facing ? p.facing === facing : undefined,
        'Facing not listed',
      );
    } else if (word === 'higher floor') {
      note(
        p.floor === undefined ? undefined : p.floor === 0 ? 'Ground floor' : `${ordinal(p.floor)} floor`,
        p.floor === undefined ? undefined : p.floor >= higherFloorFrom,
        'Floor not listed',
      );
    } else if (word === 'ground floor') {
      note(
        p.floor === undefined ? undefined : p.floor === 0 ? 'Ground floor' : `${ordinal(p.floor)} floor`,
        p.floor === undefined ? undefined : p.floor === 0,
        'Floor not listed',
      );
    }
  }
  const status: NeedStatus = missed ? 'missed' : unknown ? 'unknown' : 'met';
  return { key: 'prefers', status, text: facts.join(', ') };
}

function checkMoveIn(need: NonNullable<Needs['moveIn']>, p: PropertyRow, now: Date): NeedResult {
  if (!p.readyFrom) return { key: 'moveIn', status: 'unknown', text: 'Ready date not listed' };
  const today = isoDay(now.getTime());
  const nextYear = isoDay(Date.UTC(now.getUTCFullYear() + 1, now.getUTCMonth(), now.getUTCDate()));
  const month = monthNames[Number(p.readyFrom.slice(5, 7)) - 1] ?? '';
  const text =
    p.readyFrom <= today
      ? 'Ready now'
      : `Ready in ${month}${p.readyFrom > nextYear ? ` ${p.readyFrom.slice(0, 4)}` : ''}`;
  return { key: 'moveIn', status: p.readyFrom <= need.by ? 'met' : 'missed', text };
}

/**
 * Checks one property against the needs. Returns null when the property type is different, because that is not a
 * near miss. Each need the requirement states is a tick, a near match, a cross or "not listed".
 */
export function evaluate(
  needs: Needs,
  p: PropertyRow,
  areaKey: string | undefined,
  now: Date,
): Evaluation | null {
  if (needs.propertyType && p.propertyType !== needs.propertyType) return null;

  const results: NeedResult[] = [];
  if (needs.size) results.push(checkSize(needs.size, p));
  if (needs.budget) results.push(checkBudget(needs.budget, p));
  if (needs.area) results.push(checkArea(needs.area, p, areaKey));
  if (needs.mustHave.length > 0) results.push(checkMustHave(needs.mustHave, p));
  if (needs.prefers.length > 0) results.push(checkPrefers(needs.prefers, p));
  if (needs.moveIn) results.push(checkMoveIn(needs.moveIn, p, now));

  const middle = needs.budget ? (needs.budget.min + needs.budget.max) / 2 : 0;
  return {
    needs: results,
    met: results.filter((r) => r.status === 'met').length,
    near: results.filter((r) => r.status === 'near').length,
    unknown: results.filter((r) => r.status === 'unknown').length,
    total: results.length,
    priceGap:
      needs.budget && p.priceMin !== undefined && p.priceMax !== undefined
        ? Math.abs((p.priceMin + p.priceMax) / 2 - middle)
        : Number.MAX_SAFE_INTEGER,
  };
}

/**
 * A property is listed when it meets more than half of the needs the file can answer (4 of 6, 2 of 3), and at least
 * two needs when there are two or more. Needs the file does not mention ("not listed") are neither a tick nor a cross.
 */
export function isListed(e: Evaluation): boolean {
  const checkable = e.total - e.unknown;
  return e.met >= Math.min(2, e.total) && e.met * 2 > checkable;
}

/** Best first: more needs met, then more near matches, then the price closest to the middle of the budget. */
export function compareEvaluations(
  a: { e: Evaluation; title: string },
  b: { e: Evaluation; title: string },
): number {
  return (
    b.e.met - a.e.met ||
    b.e.near - a.e.near ||
    a.e.priceGap - b.e.priceGap ||
    a.title.localeCompare(b.title, 'en')
  );
}
