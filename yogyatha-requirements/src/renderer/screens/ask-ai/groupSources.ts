import type { AskSource } from '../../../shared/ask';
import { strings } from '../../strings';

export interface SourceGroup {
  /** The first source, used to open the file or record. */
  source: AskSource;
  places: string[];
}

/** One line per file, with all its places together, as in the design ("Rows 18 and 22"). */
export function groupSources(sources: readonly AskSource[]): SourceGroup[] {
  const groups = new Map<string, SourceGroup>();
  for (const s of sources) {
    const key = s.kind === 'record' ? `r:${s.requirementId}` : `f:${s.computerName}:${s.title}`;
    const group = groups.get(key);
    if (!group) groups.set(key, { source: s, places: s.place ? [s.place] : [] });
    else if (s.place && !group.places.includes(s.place)) group.places.push(s.place);
  }
  return [...groups.values()];
}

/** "Rows 18 and 22", or "Page 3". Places of different kinds are only listed. */
export function placesText(places: readonly string[]): string {
  const numbers = places.map((p) => /^(row|page|slide|paragraph) (\d+)$/.exec(p));
  const kind = numbers[0]?.[1];
  const text =
    places.length > 1 && kind && numbers.every((m) => m?.[1] === kind)
      ? `${kind}s ${strings.ask.list(
          numbers
            .map((m) => Number(m?.[2]))
            .sort((a, b) => a - b)
            .map(String),
        )}`
      : places.join('; ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}
