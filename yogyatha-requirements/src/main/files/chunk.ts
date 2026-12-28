import type { TextPart } from './extractors/types';

export interface Chunk {
  location: string;
  text: string;
}

const small = 500;
const large = 800;

/** Cuts a long text at a sentence or word boundary, in pieces of at most `large` characters. */
function split(text: string): string[] {
  const out: string[] = [];
  let rest = text;
  while (rest.length > large) {
    let cut = rest.lastIndexOf('. ', large);
    if (cut < small) cut = rest.lastIndexOf(' ', large);
    if (cut < small) cut = large;
    out.push(rest.slice(0, cut + 1).trim());
    rest = rest.slice(cut + 1).trim();
  }
  if (rest) out.push(rest);
  return out;
}

const numbered = /^(.*?)(row|paragraph) (\d+)$/;

/** "Plots, row 2" up to "Plots, row 8" is "Plots, rows 2 to 8", so a source never names only the first of its rows. */
function span(first: string, last: string): string {
  const a = numbered.exec(first);
  const b = numbered.exec(last);
  if (!a || !b || a[3] === b[3]) return first;
  return `${a[1]}${a[2]}s ${a[3]} to ${b[3]}`;
}

/** Spreadsheet rows and paragraphs are short and can share a chunk. A page, slide or heading keeps its own, so a source stays exact. */
const joinable = (a: string, b: string): boolean => {
  const x = numbered.exec(a);
  const y = numbered.exec(b);
  return !!x && !!y && x[1] === y[1] && x[2] === y[2]; // rows of two sheets are never joined
};

/**
 * Chunks of about 500 to 800 characters (docs/05 section 2). Short parts, such as spreadsheet rows, are joined until a
 * chunk is big enough, and the chunk keeps the places of its first and last part. Other parts are never joined.
 */
export function chunkParts(parts: readonly TextPart[]): Chunk[] {
  const chunks: Chunk[] = [];
  let current: Chunk | null = null;
  let last = '';
  const flush = () => {
    if (current?.text) chunks.push({ ...current, location: span(current.location, last) });
    current = null;
  };
  for (const part of parts) {
    if (current && !joinable(current.location, part.location)) flush();
    for (const piece of split(part.text)) {
      if (current && current.text.length + piece.length + 1 > large) flush();
      if (current) current.text += `\n${piece}`;
      else current = { location: part.location, text: piece };
      last = part.location;
      if (current.text.length >= small) flush();
    }
  }
  flush();
  return chunks;
}
