import type { ListOptionRecord } from './types';

/** Lowercase, remove spaces, dots, commas and dashes. Used to compare typed text with labels and aliases (docs/07 section C). */
export function normaliseText(text: string): string {
  return text
    .normalize('NFC')
    .toLowerCase()
    .replace(/[\s.,-]/g, '');
}

export interface Suggestion {
  option: ListOptionRecord;
  /** Records (or projects, for builders) shown beside the option, computed from data. */
  count: number;
  matchedBy: 'label' | 'alias';
  exact: boolean;
}

interface SuggestOptions {
  limit?: number;
  /** Count shown beside each suggestion. */
  countOf: (option: ListOptionRecord) => number;
}

/**
 * Suggests active options for what the user typed. Prefix matches come first, then matches inside the text.
 * Within each group the option with more records comes first, then alphabetical order.
 * Returns an empty list for empty input.
 */
export function suggestOptions(
  options: readonly ListOptionRecord[],
  typed: string,
  { limit = 8, countOf }: SuggestOptions,
): Suggestion[] {
  const needle = normaliseText(typed);
  if (!needle) return [];

  const found: (Suggestion & { rank: number })[] = [];
  for (const option of options) {
    if (option.status !== 'active' || option.deletedAt) continue;
    const candidates: { text: string; by: 'label' | 'alias' }[] = [
      { text: option.label, by: 'label' },
      ...option.aliases.map((a) => ({ text: a, by: 'alias' as const })),
    ];
    let best: { rank: number; by: 'label' | 'alias'; exact: boolean } | null = null;
    for (const c of candidates) {
      const hay = normaliseText(c.text);
      const exact = hay === needle;
      // The part before the comma ("Velachery" in "Velachery, Chennai") also counts as the whole name.
      const head = normaliseText(c.text.split(',')[0] ?? c.text);
      const isExact = exact || head === needle;
      const rank = isExact ? 0 : hay.startsWith(needle) ? 1 : hay.includes(needle) ? 2 : -1;
      if (rank >= 0 && (!best || rank < best.rank)) best = { rank, by: c.by, exact: isExact };
    }
    if (best)
      found.push({ option, count: countOf(option), matchedBy: best.by, exact: best.exact, rank: best.rank });
  }

  found.sort(
    (a, b) => a.rank - b.rank || b.count - a.count || a.option.label.localeCompare(b.option.label, 'en'),
  );
  return found.slice(0, limit).map(({ rank: _rank, ...s }) => s);
}

/** The option whose label or alias equals the typed text, ignoring case, spaces and dots. */
export function findExactOption(
  options: readonly ListOptionRecord[],
  typed: string,
): ListOptionRecord | undefined {
  const needle = normaliseText(typed);
  if (!needle) return undefined;
  return options.find(
    (o) =>
      !o.deletedAt &&
      o.status !== 'archived' &&
      [o.label, o.label.split(',')[0] ?? o.label, ...o.aliases].some((t) => normaliseText(t) === needle),
  );
}
