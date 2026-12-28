import { isFileValue } from '../../../shared/attachments';
import { formatPrice, isPriceValue } from '../../../shared/price';
import { strings } from '../../strings';

export interface FieldDiff {
  /** Where the value lives: a column, or `data.<key>`. */
  path: string;
  label: string;
  mine: unknown;
  theirs: unknown;
}

/** Details that change on every save and are not a choice for the person. */
const ignored = new Set([
  'id',
  'version',
  'updatedAt',
  'updatedBy',
  'createdAt',
  'createdBy',
  'formVersion',
  'number',
  // Links to list options: the text next to them (location, builder) is what the person reads.
  'locationId',
  'builderId',
]);

const humanize = (key: string): string => {
  const spaced = key.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
};

/** The same file on both sides, even when only one of them knows yet where it is in the shared folder. */
const sameFile = (a: unknown, b: unknown): boolean =>
  isFileValue(a) && isFileValue(b) && a.id !== undefined && a.id === b.id;

const same = (a: unknown, b: unknown): boolean =>
  sameFile(a, b) || JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

const isPlain = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** The fields where your version and theirs differ. Fields inside `data` are compared one by one. */
export function diffRecords(
  mine: Record<string, unknown>,
  theirs: Record<string, unknown>,
  labelOf: (path: string) => string | undefined = () => undefined,
): FieldDiff[] {
  const out: FieldDiff[] = [];
  const keys = [...new Set([...Object.keys(mine), ...Object.keys(theirs)])].filter((k) => !ignored.has(k));
  for (const key of keys) {
    const a = mine[key];
    const b = theirs[key];
    if (key === 'data' && (isPlain(a) || isPlain(b))) {
      const inner = [...new Set([...Object.keys(isPlain(a) ? a : {}), ...Object.keys(isPlain(b) ? b : {})])];
      for (const k of inner) {
        const av = isPlain(a) ? a[k] : undefined;
        const bv = isPlain(b) ? b[k] : undefined;
        if (!same(av, bv))
          out.push({ path: `data.${k}`, label: labelOf(`data.${k}`) ?? humanize(k), mine: av, theirs: bv });
      }
      continue;
    }
    if (!same(a, b))
      out.push({
        path: key,
        label: labelOf(key) ?? strings.conflict.fields[key] ?? humanize(key),
        mine: a,
        theirs: b,
      });
  }
  return out;
}

/** The record as it will be saved: your version, with the chosen fields taken from theirs. */
export function mergeRecords(
  mine: Record<string, unknown>,
  theirs: Record<string, unknown>,
  diffs: readonly FieldDiff[],
  takeTheirs: ReadonlySet<string>,
): Record<string, unknown> {
  const merged = structuredClone(mine);
  for (const d of diffs) {
    if (!takeTheirs.has(d.path)) continue;
    if (d.path.startsWith('data.')) {
      const k = d.path.slice(5);
      const data = isPlain(merged['data']) ? merged['data'] : {};
      if (theirs['data'] !== undefined && isPlain(theirs['data']) && k in theirs['data'])
        data[k] = theirs['data'][k];
      else delete data[k];
      merged['data'] = data;
    } else if (d.path in theirs) merged[d.path] = structuredClone(theirs[d.path]);
    else delete merged[d.path];
  }
  return merged;
}

/** A value as short text for the table. `labels` turns stored values (stage keys, user ids) into what people read. */
export function showValue(value: unknown, labels?: ReadonlyMap<string, string>): string {
  if (value === undefined || value === null || value === '') return strings.conflict.empty;
  if (typeof value === 'string') return labels?.get(value) ?? value;
  if (typeof value === 'boolean') return value ? strings.list.yes : 'No';
  if (typeof value === 'number') return String(value);
  if (isPriceValue(value)) return formatPrice(value);
  if (isFileValue(value)) return value.name;
  return JSON.stringify(value);
}
