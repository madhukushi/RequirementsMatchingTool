/** One property found in a sheet or brochure (docs/05 section 2, the `properties` table). The Phase 9 indexer fills it. */

export type SourceFileType = 'XLSX' | 'PDF' | 'DOCX' | 'PPTX' | 'MD';

export interface PropertySource {
  fileType: SourceFileType;
  fileName: string;
  /** Where in the file: "row 34" or "page 6". */
  locator: string;
  computerId: string;
  computerName: string;
}

export type Facing = 'east' | 'west' | 'north' | 'south';

export interface PropertyRow {
  id: string;
  title: string;
  /** The list value of the property type, for example `apartment`. */
  propertyType: string;
  /** The area as written in the file. It is matched to the Areas list when the rules run. */
  locationText: string;
  /** Missing means the file does not give a price. */
  priceMin?: number;
  priceMax?: number;
  sizeSqft?: number;
  bedrooms?: number;
  grounds?: number;
  facing?: Facing;
  floor?: number;
  /** Amenities from the row, as the names in `featureNames`. Missing means the file does not say. */
  features?: string[];
  /** The day the property can be moved into (YYYY-MM-DD). Missing means the file does not say. */
  readyFrom?: string;
  lat?: number;
  lng?: number;
  source: PropertySource;
}

/** A row as stored on this PC. The path stays in the main process. It is never sent to the screen. */
export interface StoredProperty extends PropertyRow {
  path?: string;
}

export const featureNames = [
  'lift',
  'car park',
  'covered car park',
  'power backup',
  'security',
  'gym',
  'swimming pool',
  'play area',
  'clubhouse',
  'gated community',
] as const;
export type Feature = (typeof featureNames)[number];

/** A feature the text names, in the order of this list. "covered car park" is checked before "car park". */
const featurePatterns: readonly (readonly [Feature, RegExp])[] = [
  ['covered car park', /\bcovered\s+(?:car\s*)?park(?:ing)?\b/i],
  ['car park', /\b(?:car\s*park(?:ing)?|parking)\b/i],
  ['lift', /\b(?:lifts?|elevators?)\b/i],
  ['power backup', /\b(?:power\s*back-?up|generator)\b/i],
  ['security', /\b(?:security|cctv)\b/i],
  ['gym', /\b(?:gym|gymnasium)\b/i],
  ['swimming pool', /\b(?:swimming\s*pool|pool)\b/i],
  ['play area', /\b(?:play\s*area|kids'?\s*play)\b/i],
  ['clubhouse', /\bclub\s*house\b/i],
  ['gated community', /\bgated\b/i],
];

/** The features a piece of text mentions, without repeats. A covered car park does not also list "car park". */
export function featuresIn(text: string): Feature[] {
  const found: Feature[] = [];
  for (const [feature, pattern] of featurePatterns) {
    if (!pattern.test(text)) continue;
    // "covered car park" already says there is a car park.
    if (feature === 'car park' && found.includes('covered car park')) continue;
    found.push(feature);
  }
  return found;
}

/** A property that lists a covered car park also has a car park. */
export function hasFeature(listed: readonly string[], wanted: string): boolean {
  if (listed.includes(wanted)) return true;
  return wanted === 'car park' && listed.includes('covered car park');
}
