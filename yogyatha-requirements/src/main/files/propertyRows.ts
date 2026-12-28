import { createHash } from 'node:crypto';
import { parseCoordinates } from '../../shared/gps';
import { parsePrice } from '../../shared/price';
import { featuresIn, type Facing, type StoredProperty } from '../../shared/properties';
import type { SheetRows } from './extractors/types';

/**
 * Finds property rows in a spreadsheet (docs/05 section 2 step 6): rows that have a price or a size and say what the
 * property is. Columns are found by the words in their headings, so "Price (lakh)", "Asking price" and "Cost" all work.
 */

type Column =
  | 'price'
  | 'sqft'
  | 'bhk'
  | 'grounds'
  | 'location'
  | 'facing'
  | 'floor'
  | 'builder'
  | 'project'
  | 'unit'
  | 'type'
  | 'ready'
  | 'amenities'
  | 'lat'
  | 'lng'
  | 'map';

const rules: readonly (readonly [Column, RegExp])[] = [
  ['sqft', /sq\.?\s*ft|sqft|square|built.?up|super.?built|carpet/i],
  ['price', /price|cost|amount|asking|budget/i],
  ['bhk', /bhk|bedroom|\bbeds?\b|configuration|unit type/i],
  ['grounds', /ground/i],
  ['facing', /facing|direction/i],
  ['floor', /floor/i],
  ['builder', /builder|developer|company/i],
  ['project', /project|society|apartment name|^name$|title/i],
  ['unit', /\bunit\b|flat|plot|house no|villa no|^no\.?$|number/i],
  ['type', /property type|^type$|category/i],
  ['ready', /possession|ready|handover|available from|completion/i],
  ['amenities', /amenit|feature|facilit|remarks|notes|details/i],
  ['lat', /^lat/i],
  ['lng', /^(lng|lon)/i],
  ['map', /gps|map/i],
  ['location', /location|locality|place|address|area|zone|neighbou?rhood/i],
];

/** The first column for each kind, by its heading. A heading is used once. */
function columnsOf(headers: readonly string[]): Partial<Record<Column, number>> {
  const found: Partial<Record<Column, number>> = {};
  const used = new Set<number>();
  headers.forEach((h, i) => {
    if (!h) return;
    for (const [kind, pattern] of rules) {
      if (found[kind] === undefined && !used.has(i) && pattern.test(h)) {
        found[kind] = i;
        used.add(i);
        return;
      }
    }
  });
  return found;
}

const units = (heading: string): 'lakh' | 'crore' | '' =>
  /lakh|lac|\bl\b/i.test(heading) ? 'lakh' : /crore|\bcr\b/i.test(heading) ? 'crore' : '';

function readPrice(text: string, heading: string): { min: number; max: number } | undefined {
  const clean = text.replace(/[₹,\s]/g, '');
  if (!clean) return undefined;
  const unit = units(heading);
  if (/^\d+(\.\d+)?$/.test(clean)) {
    const n = Number(clean);
    if (unit === 'lakh') return { min: Math.round(n * 100_000), max: Math.round(n * 100_000) };
    if (unit === 'crore') return { min: Math.round(n * 10_000_000), max: Math.round(n * 10_000_000) };
    // A bare number is rupees only when it is clearly an amount ("105" could be lakh or crore, so it is not guessed).
    return n >= 100_000 ? { min: n, max: n } : undefined;
  }
  const parsed = parsePrice(unit && /^[\d.\s-]+$/.test(text) ? `${text} ${unit}` : text);
  return parsed ?? undefined;
}

const months = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

function readReady(text: string, now: Date): string | undefined {
  const t = text.trim();
  if (!t) return undefined;
  if (/^\d{4}-\d{2}-\d{2}$/.test(t)) return t;
  if (/ready|immediate|completed|now|handed/i.test(t)) return now.toISOString().slice(0, 10);
  const m = /([A-Za-z]{3,9})\.?[\s'-]*(\d{2}|\d{4})\b/.exec(t);
  const month = m ? months.indexOf((m[1] as string).slice(0, 3).toLowerCase()) : -1;
  if (m && month >= 0) {
    const year = (m[2] as string).length === 2 ? 2000 + Number(m[2]) : Number(m[2]);
    return `${year}-${String(month + 1).padStart(2, '0')}-01`;
  }
  return undefined;
}

function readType(text: string): string | undefined {
  const t = text.toLowerCase();
  if (/villa/.test(t)) return 'villa';
  if (/plot|land/.test(t)) return 'land';
  if (/independent|house/.test(t)) return 'house';
  if (/flat|apartment|apt/.test(t)) return 'apartment';
  return undefined;
}

const num = (text: string | undefined): number | undefined => {
  const m = /(\d+(?:\.\d+)?)/.exec(text ?? '');
  return m ? Number(m[1]) : undefined;
};

export interface PropertyFileInfo {
  path: string;
  fileName: string;
  computerId: string;
  computerName: string;
  now: Date;
}

/** Property rows found in the sheets of one workbook. Rows that do not say what or how much are left out. */
export function findProperties(sheets: readonly SheetRows[], file: PropertyFileInfo): StoredProperty[] {
  const found: StoredProperty[] = [];
  for (const sheet of sheets) {
    const col = columnsOf(sheet.headers);
    const hasShape = col.price !== undefined || col.sqft !== undefined || col.bhk !== undefined;
    if (!hasShape) continue;
    const hint = readType(`${file.fileName} ${sheet.name}`);
    const head = (c: Column) => (col[c] === undefined ? '' : (sheet.headers[col[c] as number] ?? ''));

    for (const { row, cells } of sheet.rows) {
      const at = (c: Column): string => (col[c] === undefined ? '' : (cells[col[c] as number] ?? '').trim());
      const price = readPrice(at('price'), head('price'));
      const sqft = num(at('sqft').replace(/,/g, ''));
      const rowText = cells.join(' ');
      const bhkText = at('bhk') || (/(\d)\s*bhk/i.exec(rowText)?.[0] ?? '');
      const bedrooms = num(bhkText);
      let grounds = num(at('grounds')) ?? num(/(\d+(?:\.\d+)?)\s*grounds?/i.exec(rowText)?.[1]);
      if (!price && !sqft) continue;

      let propertyType = readType(at('type')) ?? hint;
      if (!propertyType)
        propertyType = bedrooms !== undefined ? 'apartment' : grounds !== undefined ? 'land' : undefined;
      if (!propertyType) continue;
      if (propertyType === 'land' && grounds === undefined && sqft) grounds = sqft / 2400;
      if (grounds !== undefined) grounds = Math.round(grounds);

      const facingText = at('facing').toLowerCase();
      const facing = /(east|west|north|south)/.exec(facingText)?.[1] as Facing | undefined;
      const floorText = at('floor');
      const floor = /ground/i.test(floorText) ? 0 : num(floorText);
      const readyFrom = readReady(at('ready'), file.now);
      const coords =
        col.lat !== undefined && col.lng !== undefined
          ? { lat: Number(at('lat')), lng: Number(at('lng')) }
          : parseCoordinates(at('map'));
      const place = at('location') || sheet.name;

      const unitLabel =
        at('unit') && /plot/i.test(head('unit'))
          ? `Plot ${at('unit')}`
          : /flat/i.test(head('unit')) && at('unit')
            ? `flat ${at('unit')}`
            : at('unit');
      const title =
        [at('builder') || at('project'), unitLabel].filter(Boolean).join(', ') || `${sheet.name}, row ${row}`;
      const amenities = col.amenities === undefined ? undefined : featuresIn(at('amenities'));

      found.push({
        id: createHash('sha1').update(`${file.path}|${sheet.name}|${row}`).digest('hex').slice(0, 20),
        title,
        propertyType,
        locationText: place,
        ...(price ? { priceMin: price.min, priceMax: price.max } : {}),
        ...(sqft ? { sizeSqft: sqft } : {}),
        ...(bedrooms !== undefined && propertyType !== 'land' ? { bedrooms } : {}),
        ...(grounds !== undefined && propertyType === 'land' ? { grounds } : {}),
        ...(facing ? { facing } : {}),
        ...(floor !== undefined ? { floor } : {}),
        ...(amenities ? { features: amenities } : {}),
        ...(readyFrom ? { readyFrom } : {}),
        ...(coords && Number.isFinite(coords.lat) && Number.isFinite(coords.lng)
          ? { lat: coords.lat, lng: coords.lng }
          : {}),
        source: {
          fileType: 'XLSX',
          fileName: file.fileName,
          locator: `row ${row}`,
          computerId: file.computerId,
          computerName: file.computerName,
        },
        path: file.path,
      });
    }
  }
  return found;
}
