import type { FormDefinition } from './types';

/** JSON with sorted keys and no undefined values, so key order never looks like a change. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => a.localeCompare(b));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

/** How many edits the draft has that are not published yet ("N changes not published"). */
export function countFormChanges(published: FormDefinition, draft: FormDefinition | null): number {
  if (!draft) return 0;
  const before = new Map(published.fields.map((f) => [f.key, { f }]));
  const after = new Map(draft.fields.map((f) => [f.key, { f }]));
  let changes = 0;
  for (const [key, { f }] of after) {
    const old = before.get(key);
    if (!old)
      changes += 1; // added
    else if (canonical(old.f) !== canonical(f)) changes += 1; // edited, hidden or made required
  }
  for (const key of before.keys()) if (!after.has(key)) changes += 1; // removed

  // A reorder counts as one change when the order of the fields both versions share is different.
  const shared = (list: FormDefinition) =>
    list.fields.map((f) => f.key).filter((k) => before.has(k) && after.has(k));
  if (shared(published).join('|') !== shared(draft).join('|')) changes += 1;
  return changes;
}
